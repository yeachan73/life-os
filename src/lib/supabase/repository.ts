import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppData } from "@/types";
import { LoadError, SaveConflictError, type LifeRepository } from "@/lib/repository";
import { HOUSEHOLD_KEY } from "@/lib/supabase/config";
import { hydrateAppData } from "@/lib/storage";

const TABLE = "life_os_state";
/** 연속 입력을 한 번의 저장으로 묶는 간격 */
const DEBOUNCE_MS = 800;

interface Waiter {
  resolve: () => void;
  reject: (e: unknown) => void;
}

/**
 * Supabase `life_os_state` (household_key='default') 1행 jsonb 저장소.
 *
 * - 낙관적 동시성: 마지막으로 읽은/쓴 updated_at 과 같을 때만 update → 배우자가 먼저 저장했으면 SaveConflictError.
 * - 연속 변경은 800ms 디바운스로 묶어 보낸다. 저장은 항상 직렬로 한 번에 하나씩.
 * - clear()는 행을 지우지 않는다 (RLS에 delete 정책 없음). 초기화는 빈 문서 저장으로 처리된다.
 */
export function createSupabaseRepository(getClient: () => SupabaseClient): LifeRepository {
  // 브라우저에서 처음 쓸 때 만든다 (SSR 중에는 클라이언트를 만들지 않도록)
  let client: SupabaseClient | null = null;
  const sb = () => (client ??= getClient());
  let version: string | null = null;
  let hasRow = false;
  let pending: { data: AppData; force: boolean } | null = null;
  let waiters: Waiter[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function write(data: AppData, force: boolean) {
    if (!hasRow) {
      const { data: row, error } = await sb().from(TABLE).insert({ household_key: HOUSEHOLD_KEY, data }).select("updated_at").single();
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
    let q = sb().from(TABLE).update({ data }).eq("household_key", HOUSEHOLD_KEY);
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
      const { data: member, error: memberError } = await sb().rpc("is_household_member");
      if (memberError) throw new LoadError("network", `데이터베이스에 연결하지 못했어요. (${memberError.message})`);
      if (member !== true) {
        throw new LoadError("not-member", "로그인은 됐지만 DB 화이트리스트(allowed_emails)에 이 이메일이 없어요. supabase/schema.sql 안내대로 등록해주세요.");
      }
      const { data: row, error } = await sb().from(TABLE).select("data, updated_at").eq("household_key", HOUSEHOLD_KEY).maybeSingle();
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

    async clear() {
      // 의도적으로 비워둠 — 이어지는 save가 문서를 통째로 덮어쓴다
    },
  };
}
