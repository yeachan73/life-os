# Project Rules: Personal Life OS Dashboard

## Tech Stack
- Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Lucide React
- Font: Pretendard (CDN or next/font/local)
- Data Layer (v1): Clean TypeScript repository pattern backed by localStorage + rich Korean seed data, structured so Supabase can be swapped in later without changing UI components.
- AI Layer: Server Route Handler (`/api/ai/briefing`) supporting Gemini API (`GEMINI_API_KEY`) with automatic rule-based + realistic mock fallback when the API key is not set.

## Strict Design System (Anti-AI-Slop Rules)
- Aesthetic: Toss / Linear / Apple Health inspired ultra-clean minimalist light & dark mode (default: crisp off-white `#F7F8FA` background, pure white `#FFFFFF` cards, subtle `1px solid #E5E8EB` borders).
- FORBIDDEN:
  - No purple/blue AI gradients or glowing neon effects.
  - No heavy drop shadows (`shadow-lg`, `shadow-xl` banned; use borders and subtle elevation).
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
