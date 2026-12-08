# Project Rules: Personal Life OS Dashboard

## Tech Stack
- Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Lucide React
- Font: Pretendard (CDN or next/font/local)
- Data Layer (v1): Clean TypeScript repository pattern backed by localStorage + rich Korean seed data, structured so Supabase can be swapped in later without changing UI components.
- AI Layer: Server Route Handler (`/api/ai/briefing`) supporting Gemini API (`GEMINI_API_KEY`) with automatic rule-based + realistic mock fallback when the API key is not set.

## Design System (Soft UI — v2.15, 사용자 지정 "gradient-colored-ui-kit-collection" 기준)
- Aesthetic: soft UI. Grey-blue page background (`#E9EEF3`), white rounded cards (`card-soft`: 하얀 면 + 밝은 테두리 + 부드러운 그림자 `--shadow-soft`), large radius (`--radius: 0.9rem`). Dark mode keeps the same structure (`#12151B` / `#1B1F27`).
- Accent: sky-blue → indigo gradient (`bg-gradient-brand`, `--brand-from` → `--brand-to`) only for primary buttons, active chips/tabs, progress bars, switches, user chat bubbles. Everything else stays white/grey. Status colors (good/warn/bad) stay solid.
- Font: Montserrat for Latin · numbers (next/font), Pretendard for Hangul.
- Use the tokens/utilities (`card-soft`, `shadow-soft`, `shadow-soft-sm`, `shadow-brand`, `bg-gradient-brand`) instead of ad-hoc colors or Tailwind `shadow-lg/xl`.
- FORBIDDEN:
  - No neon glows, no multi-color rainbow gradients, no gradients on body text or large backgrounds.
  - No emoji spam in headings or navigation labels. Use Lucide icons (`strokeWidth={1.75}`) consistently.
  - No generic placeholder charts with meaningless random numbers.
- Typography & Numbers:
  - Apply `tabular-nums` to ALL numbers, currencies, dates, D-Days, and elapsed days (`D+N`).
  - Clear visual hierarchy: strong dark ink (`#191F28`) for primary values, muted slate (`#6B7684`) for secondary labels.
- Mobile-First & PWA:
  - Minimum touch target height `44px` for all interactive elements.
  - Include `manifest.json` and iOS safe-area handling (`env(safe-area-inset-bottom)`).
  - Mobile (<768px): Bottom Tab Bar (5 tabs) + single-column layout (2-column only for compact summary metric cards).
  - PC (>=768px): Fixed Left Sidebar (240px) + clean Bento Grid layout (`max-w-6xl`).
- UX Polish:
  - Micro-interactions (`active:scale-[0.98] transition-transform`), smooth tab transitions, toast feedback on actions.
  - Include proper Empty States and Skeleton loading states.

## Autonomous Execution Rules
- Do NOT stop to ask clarifying questions. Make pragmatic, high-taste decisions and document them in `PROGRESS.md`.
- After every major milestone, run `npm run lint` and `npm run build` (TypeScript check) and fix all errors before moving on.
- Never leave `TODO` stubs or dead buttons; every button must perform a real state update or action.
