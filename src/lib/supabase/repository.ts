import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppData } from "@/types";
import { LoadError, SaveConflictError, type LifeRepository } from "@/lib/repository";
import { hydrateAppData } from "@/lib/storage";

const TABLE = "household_state";
/** 연속 입력을 한 번의 저장으로 묶는 간격 */
const DEBOUNCE_MS = 800;

interface Waiter {
  resolve: () => void;
  reject: (e: unknown) => void;
}

/**
 * Supabase `household_state` 저장소 — 내가 속한 공간(household)의 문서 1행 jsonb.
 *
 * - 처음 로그인하면 ensure_household()가 내 공간을 만든다. 공간마다 데이터가 따로 저장된다.
 *   배우자 · 가족은 초대 코드로 같은 공간에 합류해 같은 문서를 쓴다.
 * - 낙관적 동시성: 마지막으로 읽은/쓴 updated_at 과 같을 때만 update → 배우자가 먼저 저장했으면 SaveConflictError.
 * - 연속 변경은 800ms 디바운스로 묶어 보낸다. 저장은 항상 직렬로 한 번에 하나씩.
 * - clear()는 행을 지우지 않는다 (RLS에 delete 정책 없음). 초기화는 빈 문서 저장으로 처리된다.
 */
export function createSupabaseRepository(getClient: () => SupabaseClient): LifeRepository {
  // 브라우저에서 처음 쓸 때 만든다 (SSR 중에는 클라이언트를 만들지 않도록)
  let client: SupabaseClient | null = null;
  const sb = () => (client ??= getClient());
  let householdId: string | null = null;
  let version: string | null = null;
  let hasRow = false;
  let pending: { data: AppData; force: boolean } | null = null;
  let waiters: Waiter[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function write(data: AppData, force: boolean) {
    if (!householdId) throw new Error("공간 정보를 아직 불러오지 못했어요.");
    if (!hasRow) {
      const { data: row, error } = await sb().from(TABLE).insert({ household_id: householdId, data }).select("updated_at").single();
      if (error) {
        // 그 사이 다른 기기가 행을 만들었다
        if (error.code === "23505") {
          if (!force) throw new SaveConflictError();
          hasRow = true;
          return write(data, true);
        }
        throw error;
      }
      hasRow = true;
      version = row.updated_at as string;
      return;
    }
    let q = sb().from(TABLE).update({ data }).eq("household_id", householdId);
    if (!force && version) q = q.eq("updated_at", version);
    const { data: rows, error } = await q.select("updated_at");
    if (error) throw error;
    if (!rows?.length) throw new SaveConflictError();
    version = rows[0].updated_at as string;
  }

  function flushNow(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = null;
    const job = pending;
    const list = waiters;
    pending = null;
    waiters = [];
    if (!job) return chain;
    chain = chain
      .catch(() => undefined)
      .then(() => write(job.data, job.force))
      .then(
        () => list.forEach((w) => w.resolve()),
        (e: unknown) => {
          list.forEach((w) => w.reject(e));
        },
      );
    return chain;
  }

  return {
    kind: "cloud",

    async load() {
      const { data: info, error: infoError } = await sb().rpc("ensure_household");
      if (infoError) {
        if (infoError.message.includes("not_allowed")) {
          throw new LoadError("not-member", "가입이 허용되지 않은 계정이에요. 앱 관리자에게 이메일 등록을 요청해주세요.");
        }
        if (infoError.code === "PGRST202" || infoError.message.includes("ensure_household")) {
          throw new LoadError("network", "데이터베이스가 아직 새 구조로 준비되지 않았어요. supabase/households.sql을 실행해주세요.");
        }
        throw new LoadError("network", `데이터베이스에 연결하지 못했어요. (${infoError.message})`);
      }
      householdId = (info as { id?: string } | null)?.id ?? null;
      if (!householdId) throw new LoadError("network", "내 공간 정보를 받지 못했어요. 다시 시도해주세요.");
      const { data: row, error } = await sb().from(TABLE).select("data, updated_at").eq("household_id", householdId).maybeSingle();
      if (error) throw new LoadError("network", `데이터를 불러오지 못했어요. (${error.message})`);
      if (!row) {
        hasRow = false;
        version = null;
        return null;
      }
      hasRow = true;
      version = row.updated_at as string;
      // 행은 있지만 아직 빈 문서({})면 처음 상태로 취급
      if (!row.data || (typeof row.data === "object" && Object.keys(row.data as object).length === 0)) return null;
      return hydrateAppData(row.data);
    },

    save(data, opts) {
      return new Promise<void>((resolve, reject) => {
        pending = { data, force: !!opts?.force || !!pending?.force };
        waiters.push({ resolve, reject });
        if (opts?.force) {
          void flushNow();
          return;
        }
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void flushNow(), DEBOUNCE_MS);
      });
    },

    flush() {
      return flushNow().catch(() => undefined);
    },

    async pull() {
      if (!householdId || pending || timer) return undefined;
      await chain.catch(() => undefined);
      const { data: row, error } = await sb().from(TABLE).select("data, updated_at").eq("household_id", householdId).maybeSingle();
      if (error || !row || row.updated_at === version || pending || timer) return undefined;
      let fresh: AppData;
      try {
        fresh = hydrateAppData(row.data);
      } catch {
        return undefined;
      }
      return {
        data: fresh,
        commit: () => {
          hasRow = true;
          version = row.updated_at as string;
        },
      };
    },

    async clear() {
      // 의도적으로 비워둠 — 이어지는 save가 문서를 통째로 덮어쓴다
    },
  };
}
