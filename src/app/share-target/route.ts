/**
 * 공유 대상(Web Share Target) 예비 경로.
 * 보통은 서비스 워커(public/sw.js)가 이 POST를 가로채 공유된 사진 · 글을 앱으로 넘긴다.
 * 서비스 워커가 아직 설치되기 전이면 여기로 와서, 앱을 열고 다시 공유해 달라고 안내한다.
 */
export async function POST(request: Request) {
  return Response.redirect(new URL("/?shared=retry", request.url), 303);
}

export async function GET(request: Request) {
  return Response.redirect(new URL("/", request.url), 303);
}
