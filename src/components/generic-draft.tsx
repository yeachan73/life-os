"use client";

/**
 * 범용 액션(추가 · 수정 · 삭제 · 기록) 확인 카드의 본문.
 * 목록표(lib/ai/entities.ts)의 필드 정의대로 입력 칸을 그린다 — 데이터 종류마다 따로 만들 필요가 없다.
 */
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SelectField, toNumber } from "@/components/form";
import { entitySpec, getPath, type FieldSpec } from "@/lib/ai/entities";
import { BATCH, NONE, parentOptions, targetOptions, type GenericAction } from "@/lib/ai/generic-actions";
import { useLife } from "@/lib/store";
import type { Draft } from "@/components/action-drafts";
import { ExtrasEditor } from "@/components/item-details";

function FieldEditor({ f, id, value, onValue }: { f: FieldSpec; id: string; value: unknown; onValue: (v: unknown) => void }) {
  switch (f.type) {
    case "money":
      return <NumberInput id={id} value={typeof value === "number" ? value : ""} onChange={(v) => onValue(v === "" ? undefined : toNumber(v))} suffix="원" />;
    case "number":
      return (
        <Input
          id={id}
          inputMode="decimal"
          value={value === undefined || value === null ? "" : String(value)}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.-]/g, "");
            onValue(t === "" ? undefined : Number.isFinite(Number(t)) ? Number(t) : value);
          }}
        />
      );
    case "date":
      return <Input id={id} type="date" value={typeof value === "string" ? value : ""} onChange={(e) => onValue(e.target.value || undefined)} />;
    case "time":
      return <Input id={id} type="time" value={typeof value === "string" ? value : ""} onChange={(e) => onValue(e.target.value || undefined)} />;
    case "bool":
      return (
        <SelectField
          id={id}
          value={value === true ? "true" : value === false ? "false" : "unset"}
          onChange={(v) => onValue(v === "unset" ? undefined : v === "true")}
          options={[
            { value: "true", label: "예" },
            { value: "false", label: "아니요" },
            ...(value === undefined ? [{ value: "unset", label: "선택" }] : []),
          ]}
        />
      );
    case "enum":
      return (
        <SelectField
          id={id}
          value={typeof value === "string" ? value : NONE}
          onChange={(v) => onValue(v === NONE ? undefined : v)}
          options={[...(typeof value === "string" ? [] : [{ value: NONE, label: "선택" }]), ...(f.options ?? [])]}
        />
      );
    case "tags":
      return (
        <Input
          id={id}
          value={Array.isArray(value) ? value.join(", ") : ""}
          placeholder="쉼표로 구분"
          onChange={(e) => {
            const list = e.target.value.split(",").map((x) => x.trim());
            onValue(list.some(Boolean) ? list : undefined);
          }}
        />
      );
    default:
      return <Input id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onValue(e.target.value)} />;
  }
}

export function GenericDraftBody({ draft, action: a, onChange }: { draft: Draft; action: GenericAction; onChange: (d: Draft) => void }) {
  const { data, today } = useLife();
  const spec = entitySpec(a.entity);
  if (!spec) return null;
  const id = (f: string) => `gd-${draft.key}-${f}`;
  const set = (next: GenericAction) => onChange({ ...draft, action: next });

  const parents = spec.parent ? parentOptions(spec, data) : [];
  const batchParent = draft.parentId.startsWith(BATCH);
  const targets = a.type === "CREATE" || spec.singleton ? [] : targetOptions(spec, data, draft.parentId, today);
  const targetLabel = targets.find((t) => t.id === draft.refId)?.label;

  /* 보여줄 필드: 추가는 필수 필드 + 받은 필드, 수정은 바꾸는 필드만 */
  const shownFields =
    a.type === "CREATE" || a.type === "UPDATE"
      ? spec.fields.filter((f) => f.key in a.fields || (a.type === "CREATE" && f.required) || (a.type === "UPDATE" && spec.key === "child" && !data.child && f.required))
      : [];

  return (
    <>
      {spec.parent ? (
        <Field label={entitySpec(spec.parent.key)!.label} htmlFor={id("parent")}>
          <SelectField
            id={id("parent")}
            value={draft.parentId}
            onChange={(v) => onChange({ ...draft, parentId: v, refId: NONE })}
            options={[
              ...(batchParent ? [{ value: draft.parentId, label: `새로 추가하는 ${a.type === "CREATE" && a.parent ? a.parent : "항목"}` }] : []),
              ...(draft.parentId === NONE ? [{ value: NONE, label: "선택" }] : []),
              ...parents.map((p) => ({ value: p.id, label: p.label })),
            ]}
          />
        </Field>
      ) : null}

      {a.type !== "CREATE" && !spec.singleton ? (
        <Field label={a.type === "DELETE" ? `삭제할 ${spec.label}` : `대상 ${spec.label}`} htmlFor={id("target")}>
          <SelectField
            id={id("target")}
            value={draft.refId}
            onChange={(v) => onChange({ ...draft, refId: v })}
            options={[...(draft.refId === NONE ? [{ value: NONE, label: a.target ? `"${a.target}" 못 찾음 · 선택` : "선택" }] : []), ...targets.map((t) => ({ value: t.id, label: t.label }))]}
          />
        </Field>
      ) : null}

      {a.type === "DELETE" ? (
        <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{targetLabel ? `'${targetLabel}'을(를) 삭제해요. 반영 뒤 [되돌리기]로 복구할 수 있어요.` : "삭제할 항목을 골라주세요."}</p>
      ) : null}

      {a.type === "LOG" ? (
        <div className="grid grid-cols-2 gap-2">
          <Field label={a.undo ? "취소할 날짜" : "날짜"} htmlFor={id("date")}>
            <Input id={id("date")} type="date" value={a.date} onChange={(e) => set({ ...a, date: e.target.value })} />
          </Field>
          {spec.log?.value && !a.undo ? (
            <Field label={spec.log.value.split(" (")[0]} htmlFor={id("value")}>
              <Input
                id={id("value")}
                inputMode="decimal"
                value={a.value === undefined ? "" : String(a.value)}
                onChange={(e) => {
                  const t = e.target.value.replace(/[^\d.-]/g, "");
                  set({ ...a, value: t === "" ? undefined : Number(t) });
                }}
              />
            </Field>
          ) : null}
          {spec.log?.note && !a.undo ? (
            <Field label="메모" htmlFor={id("note")} className="col-span-2">
              <Input id={id("note")} value={a.note ?? ""} onChange={(e) => set({ ...a, note: e.target.value || undefined })} />
            </Field>
          ) : null}
        </div>
      ) : null}

      {shownFields.length ? (
        <div className="grid grid-cols-2 gap-2">
          {shownFields.map((f) => {
            const value = a.type === "CREATE" || a.type === "UPDATE" ? (f.key in a.fields ? a.fields[f.key] : getPath(a.fields, f.key)) : undefined;
            const wide = f.type === "text" || f.type === "url" || f.type === "tags";
            return (
              <Field key={f.key} label={f.label} htmlFor={id(f.key)} className={wide ? "col-span-2" : undefined}>
                <FieldEditor
                  f={f}
                  id={id(f.key)}
                  value={value}
                  onValue={(v) => {
                    if (a.type !== "CREATE" && a.type !== "UPDATE") return;
                    const fields = { ...a.fields };
                    if (v === undefined && a.type === "CREATE") delete fields[f.key];
                    else fields[f.key] = v === undefined ? null : v;
                    set({ ...a, fields });
                  }}
                />
              </Field>
            );
          })}
        </div>
      ) : null}
      {a.type === "CREATE" || a.type === "UPDATE" ? (
        <ExtrasEditor
          idPrefix={id("extras")}
          value={a.fields.extras as Record<string, string | null> | undefined}
          onChange={(v) => {
            const fields = { ...a.fields };
            if (v) fields.extras = v;
            else delete fields.extras;
            set({ ...a, fields });
          }}
        />
      ) : null}
    </>
  );
}
