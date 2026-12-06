"use client";

import { useRef } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Baby,
  Bell,
  BookOpen,
  Bot,
  ChevronRight,
  House,
  Lightbulb,
  Plane,
  Plus,
  Repeat,
  Share2,
  ShieldCheck,
  Smartphone,
  Sprout,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

/* ───────── 내용 ───────── */

const SECTIONS = [
  { id: "guide-start", label: "시작하기" },
  { id: "guide-ai", label: "AI 비서" },
  { id: "guide-tabs", label: "탭별 기능" },
  { id: "guide-routine", label: "추천 사용법" },
  { id: "guide-phone", label: "휴대폰 설정" },
  { id: "guide-share", label: "함께 쓰기 · 안전" },
] as const;

const EXAMPLES: { group: string; items: string[] }[] = [
  { group: "기록하기", items: ["점심 김밥 4,500원 현대카드로 결제했어", "비타민이랑 오메가3 먹었어", "오늘 아침 체중 68.2kg", "오늘 영어 공부했어"] },
  {
    group: "만들기",
    items: ["매일 자기 전에 마그네슘 먹는 루틴 만들어줘", "다음 달 15일 아버지 생신 일정 넣어줘", "3월에 오사카 여행 만들고 항공편이랑 숙소도 넣어줘"],
  },
  { group: "고치기 · 지우기", items: ["넷플릭스 구독료 17,000원으로 바꿔줘", "어제 영어 공부 체크 취소해줘", "다 쓴 스타벅스 기프티콘 사용 처리해줘"] },
  { group: "물어보기", items: ["이번 주말 쓸 기프티콘이랑 실적 채울 카드 알려줘", "겹치거나 빠듯한 일정 있어?", "요즘 밀린 주기 관리랑 안 한 취미 뭐야?"] },
];

const TABS: { href: string; icon: LucideIcon; title: string; where: string; points: string[] }[] = [
  {
    href: "/",
    icon: House,
    title: "홈",
    where: "하단 탭 첫 번째",
    points: [
      "'오늘 챙길 일'에 밀린 관리, 다가오는 일정, 사라질 포인트, 결제일, 예산 초과를 모아 보여줘요.",
      "[실행하기]는 예약 문구를 복사하고 예약 링크를 열어요. [완료 처리]·[다음 주로 미루기]로 정리해요.",
      "이번 달 지출, 가장 가까운 큰 일정, 임박한 관리 항목을 한눈에 봐요.",
    ],
  },
  {
    href: "/family",
    icon: Baby,
    title: "가족 · 육아",
    where: "하단 탭",
    points: [
      "아이 주수 · 개월 수에 맞춰 검진 · 접종 · 행정 신청 중 '지금 챙길 것'을 알려줘요.",
      "생일 · 기념일은 매년 자동으로 반복되고, 선물 예산과 준비 체크리스트를 붙일 수 있어요.",
    ],
  },
  {
    href: "/finance",
    icon: Wallet,
    title: "자산 · 소비",
    where: "하단 탭",
    points: [
      "요약 · 지출: 예산 대비 사용률, 하루 권장 지출, 월말 예상 지출, 위시리스트.",
      "고정비 · 구독: 다음 결제일, 일시정지, 포인트 · 멤버십 소멸일.",
      "카드 · 혜택: 카드 이벤트 실적 부족액과 해지 권장일, 기프티콘 만료일, 응모 발표일.",
    ],
  },
  {
    href: "/growth",
    icon: Sprout,
    title: "성장 · 취미",
    where: "하단 탭",
    points: ["주간 목표 횟수를 정하고 원터치로 체크인하면 4주 달성률과 연속 기록이 쌓여요.", "취미별 활동 기록과 예약 일정을 남겨요."],
  },
  {
    href: "/care",
    icon: Repeat,
    title: "주기 · 관리",
    where: "하단 [전체] 안",
    points: [
      "미용실 · 필터 교체 · 차량 점검처럼 반복되는 일을 마지막 날짜와 권장 주기로 관리해요.",
      "오늘의 영양제 · 루틴을 시간대별로 체크하고, 건강검진 수치 추이를 봐요.",
    ],
  },
  {
    href: "/travel",
    icon: Plane,
    title: "여행",
    where: "하단 [전체] 안",
    points: ["여행마다 항공 · 숙소 · 렌터카 · 일정 · 준비물을 한곳에 모아요.", "다녀온 여행은 연도별 경비 · 기간 기록으로 남아요."],
  },
];

const ROUTINE: { when: string; what: string }[] = [
  { when: "아침", what: "홈의 '오늘 챙길 일'만 훑어보세요. 처리할 것만 추려져 있어요." },
  { when: "그때그때", what: "돈을 쓰거나 무언가 했으면 AI 비서에 바로 말하세요. 10초면 끝나요. 정리는 AI가 해요." },
  { when: "결제 문자 · 영수증", what: "따로 옮겨 적지 말고 공유하거나 사진으로 보내세요." },
  { when: "밤 9시", what: "저녁 알림을 받고 안 한 영양제 · 루틴을 마저 체크해요." },
  { when: "일주일에 한 번", what: "가족 · 자산 · 성장 탭 위의 [AI 큐레이션 받기]로 한 주를 점검해요." },
];

/* ───────── 조각 ───────── */

function Section({ id, icon: Icon, title, children }: { id: string; icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-2">
      <h3 id={`${id}-h`} className="flex items-center gap-2 text-[17px] font-bold text-ink">
        <Icon strokeWidth={1.75} className="size-5 text-ink-2" />
        {title}
      </h3>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-[14px] leading-relaxed text-ink-2">
          <span aria-hidden className="mt-[9px] size-1 shrink-0 rounded-full bg-ink-3" />
          <span className="min-w-0">{t}</span>
        </li>
      ))}
    </ul>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-line bg-surface p-4">{children}</div>;
}

function BoxTitle({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <p className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-ink">
      <Icon strokeWidth={1.75} className="size-[18px] text-ink-2" />
      {children}
    </p>
  );
}

/* ───────── 시트 ───────── */

export function GuideSheet({
  open,
  onOpenChange,
  onTryExample,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** 예시 문장을 누르면 설명서를 닫고 AI 비서 입력창에 채운다 */
  onTryExample: (text: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const jump = (id: string) => {
    const box = scrollRef.current;
    const el = box?.querySelector<HTMLElement>(`#${id}`);
    if (box && el) box.scrollTo({ top: el.offsetTop - box.offsetTop - 8, behavior: "smooth" });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby="guide-desc" className="h-[92dvh] md:h-auto">
        <div data-sheet-drag className="touch-none border-b border-line px-5 pb-3 md:pt-4">
          <div className="flex min-h-11 items-center pr-11">
            <SheetTitle className="text-[19px] font-bold text-ink">사용 설명서</SheetTitle>
          </div>
          <SheetDescription id="guide-desc" className="text-[13px] text-ink-3">
            Life OS로 할 수 있는 일과 덜 손대고 쓰는 방법이에요.
          </SheetDescription>
          <nav aria-label="설명서 목차" className="-mx-5 mt-1 overflow-x-auto px-5 [scrollbar-width:none]">
            <ul className="flex w-max gap-1.5 md:w-auto md:flex-wrap md:gap-x-1.5 md:gap-y-0">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => jump(s.id)}
                    className="flex h-11 items-center transition-transform active:scale-[0.97]"
                  >
                    <span className="flex h-9 items-center rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-ink-2">{s.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-8 overflow-y-auto px-5 pt-5 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          {/* 1. 시작하기 */}
          <Section id={SECTIONS[0].id} icon={BookOpen} title="Life OS는 이런 앱이에요">
            <p className="text-[14px] leading-relaxed text-ink-2">
              돈 · 가족 · 건강 루틴 · 반복 관리 · 여행처럼 흩어진 생활 기록을 한곳에 모으고, <b className="font-semibold text-ink">챙겨야 할 때 먼저 알려주는</b> 앱이에요.
              기록은 세 가지 방법 중 편한 걸 쓰면 돼요.
            </p>
            <ol className="space-y-2">
              {[
                { icon: Bot, t: "AI 비서 (추천)", d: "말하거나 적거나 사진을 보내면 알아서 기록 · 수정 · 삭제해요. 모바일 오른쪽 아래 검은 버튼이에요." },
                { icon: Plus, t: "+ 빠른 기록", d: "AI 비서 옆 흰 버튼이에요. 결제 문자 붙여넣기, 또는 지출 · 가족 일정 · 주기 완료 · 체크인을 직접 입력해요." },
                { icon: ChevronRight, t: "각 탭에서 직접", d: "항목을 눌러 고치거나, 탭마다 있는 추가 버튼으로 자세히 입력해요." },
              ].map(({ icon: Icon, t, d }, i) => (
                <li key={t} className="flex gap-3 rounded-2xl border border-line bg-surface p-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
                    <Icon strokeWidth={1.75} className="size-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-ink">
                      <span className="tabular-nums text-ink-3">{i + 1}.</span> {t}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-3">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Section>

          {/* 2. AI 비서 */}
          <Section id={SECTIONS[1].id} icon={Bot} title="AI 비서 잘 쓰는 법">
            <Bullets
              items={[
                <>
                  <b className="font-semibold text-ink">마이크</b>를 누르고 말한 뒤 ■를 누르면 바로 보내요. 글로 적어도 되고, 영수증 · 예약 화면 사진도 읽어요.
                </>,
                <>
                  <b className="font-semibold text-ink">한 번에 여러 개</b> 말해도 돼요. &ldquo;점심 9천원 쓰고 비타민 먹었어&rdquo;는 두 건으로 나눠 기록해요.
                </>,
                <>
                  AI가 정리한 내용을 카드로 먼저 보여주고 &ldquo;이렇게 반영할까요?&rdquo;라고 물어요. 카드에서 고친 뒤 <b className="font-semibold text-ink">[반영하기]</b>를 누르면 저장돼요.
                </>,
                "확인 없이 바로 저장하고 싶다면 설정 › AI 브리핑 › 'AI 비서 기록 바로 반영'을 켜세요. 반영 뒤에도 [되돌리기]가 남아요.",
                <>
                  담당 원장 · 보증 기간 · 퇴소일처럼 <b className="font-semibold text-ink">정해진 칸이 없는 정보</b>도 버리지 않고 쌓아둬요. 카드에는 핵심만 보이고, <b className="font-semibold text-ink">[자세히]</b>를 누르면 전부 볼 수 있어요.
                </>,
                "날짜를 말하지 않으면 오늘로 기록해요. '어제', '지난 토요일'처럼 말하면 그 날짜로 들어가요.",
              ]}
            />
            <p className="pt-1 text-[13px] font-semibold text-ink-3">눌러서 바로 써보세요 · 보내기 전에 고칠 수 있어요</p>
            <div className="space-y-4">
              {EXAMPLES.map((g) => (
                <div key={g.group}>
                  <p className="mb-1.5 text-[13px] font-medium text-ink-2">{g.group}</p>
                  <ul className="space-y-1.5">
                    {g.items.map((q) => (
                      <li key={q}>
                        <button
                          type="button"
                          onClick={() => onTryExample(q)}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-left text-[14px] text-ink-2 transition-transform active:scale-[0.98]"
                        >
                          <span className="min-w-0 flex-1">&ldquo;{q}&rdquo;</span>
                          <ArrowUpRight strokeWidth={1.75} className="size-4 shrink-0 text-ink-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="text-[12px] leading-relaxed text-ink-3">AI는 계정당 하루 150회까지 쓸 수 있어요. 가끔 세부 내용(카드 이름 등)을 놓치면 대화에서 &ldquo;카드는 현대카드야&rdquo;처럼 덧붙이면 고쳐요.</p>
          </Section>

          {/* 3. 탭별 기능 */}
          <Section id={SECTIONS[2].id} icon={House} title="탭별로 할 수 있는 일">
            <ul className="space-y-2.5">
              {TABS.map(({ href, icon: Icon, title, where, points }) => (
                <li key={href}>
                  <Box>
                    <div className="mb-2 flex items-center gap-2">
                      <Icon strokeWidth={1.75} className="size-[18px] text-ink-2" />
                      <span className="text-[15px] font-semibold text-ink">{title}</span>
                      <span className="text-[12px] text-ink-3">{where}</span>
                      <Link
                        href={href}
                        onClick={() => onOpenChange(false)}
                        className="ml-auto flex h-11 items-center gap-0.5 rounded-lg px-2 text-[13px] font-medium text-ink-2 transition-transform active:scale-[0.97] -mr-2 -my-3"
                      >
                        열기
                        <ChevronRight strokeWidth={1.75} className="size-4" />
                      </Link>
                    </div>
                    <Bullets items={points} />
                  </Box>
                </li>
              ))}
            </ul>
          </Section>

          {/* 4. 추천 사용법 */}
          <Section id={SECTIONS[3].id} icon={Lightbulb} title="이렇게 쓰면 가장 편해요">
            <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {ROUTINE.map((r) => (
                <li key={r.when} className="flex gap-3 px-4 py-3">
                  <span className="w-[88px] shrink-0 text-[13px] font-semibold text-ink">{r.when}</span>
                  <span className="min-w-0 text-[14px] leading-relaxed text-ink-2">{r.what}</span>
                </li>
              ))}
            </ol>
            <p className="text-[13px] leading-relaxed text-ink-3">
              처음엔 많이 채우지 않아도 돼요. 자주 쓰는 영양제 · 구독 · 반복 관리 몇 개만 넣어두면 그다음부터는 앱이 먼저 알려줘요.
            </p>
          </Section>

          {/* 5. 휴대폰 설정 */}
          <Section id={SECTIONS[4].id} icon={Smartphone} title="휴대폰에서 더 편하게">
            <Box>
              <BoxTitle icon={Smartphone}>홈 화면에 추가하기</BoxTitle>
              <Bullets
                items={[
                  "아이폰(Safari): 아래쪽 공유 버튼 › '홈 화면에 추가'.",
                  "안드로이드(Chrome): 오른쪽 위 ⋮ › '홈 화면에 추가' 또는 '앱 설치'.",
                  "앱처럼 전체 화면으로 열리고, 알림 · 공유 기능은 이렇게 추가한 앱에서 잘 동작해요.",
                ]}
              />
            </Box>
            <Box>
              <BoxTitle icon={Bell}>저녁 루틴 알림</BoxTitle>
              <Bullets
                items={[
                  "설정 › 저녁 루틴 알림을 켜면 매일 밤 9시쯤 아직 안 한 영양제 · 루틴을 알려줘요.",
                  "안드로이드 · PC는 알림의 [다 했어요]를 누르면 앱을 열지 않아도 체크돼요.",
                  "아이폰은 홈 화면에 추가한 앱에서 켜야 알림이 와요.",
                ]}
              />
            </Box>
            <Box>
              <BoxTitle icon={Share2}>공유하기로 바로 기록 (안드로이드)</BoxTitle>
              <Bullets
                items={[
                  "결제 문자 · 영수증 사진 · 예약 화면에서 공유 › Life OS를 고르면 AI 비서가 열리고 바로 기록해요.",
                  "아이폰은 앱 아이콘을 길게 눌러 'AI 비서에게 말하기'로 바로 열 수 있어요.",
                ]}
              />
            </Box>
          </Section>

          {/* 6. 함께 쓰기 · 안전 */}
          <Section id={SECTIONS[5].id} icon={Users} title="함께 쓰기 · 데이터 안전">
            <Box>
              <BoxTitle icon={Users}>배우자 · 가족과 함께 쓰기</BoxTitle>
              <Bullets
                items={[
                  "설정 › 함께 쓰는 사람에서 초대 코드를 복사해 보내세요.",
                  "상대가 가입한 뒤 같은 메뉴에 코드를 넣으면 같은 데이터를 함께 봐요. 앱으로 돌아올 때마다 최신 내용으로 맞춰져요.",
                ]}
              />
            </Box>
            <Box>
              <BoxTitle icon={ShieldCheck}>실수해도 괜찮아요</BoxTitle>
              <Bullets
                items={[
                  "완료 · 삭제 · AI 반영 뒤에 나오는 [되돌리기]로 바로 되돌릴 수 있어요.",
                  "가끔 설정 › 데이터 › JSON 백업을 받아두면 언제든 복원할 수 있어요.",
                  "AI에는 계산된 요약만 보내요. 메모 · 예약번호 · 자산 금액은 보내지 않아요.",
                ]}
              />
            </Box>
            <p className="text-center text-[12px] text-ink-3">이 설명서는 설정이나 메뉴(모바일은 하단 [전체])에서 다시 열 수 있어요.</p>
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
