/**
 * Gmail → 구슬 연동용 Google Apps Script 원문 (설정 > Gmail 연동의 [스크립트 복사]).
 * 사용자의 구글 계정 안에서 돌고, 비밀값은 스크립트 속성(GUSEUL_SECRET)에만 둔다 — 원문에는 넣지 않는다.
 */
export function gmailAppsScript(origin: string): string {
  return `/**
 * 구슬 · Gmail 연동
 * 예약 · 일정 · 멤버십 메일을 읽어 구슬의 여행 · 일정 · 멤버십에 자동으로 넣어요.
 *
 * 처음 한 번:
 *  1) 왼쪽 톱니(프로젝트 설정) > 스크립트 속성 > GUSEUL_SECRET = 연동 키(WALLET_IMPORT_SECRET 값)
 *  2) 위에서 함수 setup 을 골라 [실행] → 권한 허용
 *     → 지난 하루치 메일을 처리하고, 이후 15분마다 자동으로 돌아요.
 *  지난 2주 메일도 넣고 싶으면 backfill 을 한 번 실행하세요.
 *
 * 본문과 함께 PDF · 사진 첨부(e-티켓 · 바우처 · 여정표 등)도 보내 AI가 읽어요.
 * 광고 · 소셜 · 포럼 탭 메일은 보내지 않아요. 반영된 메일에는 '구슬' 라벨이 붙어요.
 */
const ENDPOINT = '${origin}/api/mail/ingest';
const LABEL = '구슬';
const SKIP = '-in:chats -in:sent -in:drafts -in:spam -category:promotions -category:social -category:forums';
const MAX_PER_RUN = 15;
const DAY = 24 * 3600 * 1000;
/** 첨부는 합쳐서 이만큼까지 (서버 요청 한도 4.5MB · base64로 4/3배) */
const ATTACH_BUDGET = 3000000;
const MAX_FILES = 5;
/** 이보다 작은 사진은 로고 · 서명 이미지로 보고 건너뛴다 */
const MIN_IMAGE = 20000;
const READABLE = /^(application\\/pdf|image\\/(jpeg|png|webp|heic|heif))$/i;

function setup() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'syncMail'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncMail').timeBased().everyMinutes(15).create();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('LAST_TIME')) props.setProperty('LAST_TIME', String(Date.now() - DAY));
  syncMail();
}

/** 지난 2주 메일을 한 번 훑는다 (몇 분 걸릴 수 있어요) */
function backfill() {
  PropertiesService.getScriptProperties().setProperty('LAST_TIME', String(Date.now() - 14 * DAY));
  run_(14, 40);
}

function syncMail() {
  run_(2, MAX_PER_RUN);
}

function run_(days, limit) {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('GUSEUL_SECRET');
  if (!secret) throw new Error('스크립트 속성에 GUSEUL_SECRET(연동 키)을 넣어주세요.');
  const last = Number(props.getProperty('LAST_TIME') || Date.now() - DAY);
  const done = JSON.parse(props.getProperty('DONE_IDS') || '[]');
  const fails = JSON.parse(props.getProperty('FAILS') || '{}');
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const started = Date.now();

  const messages = [];
  GmailApp.search('newer_than:' + days + 'd ' + SKIP, 0, 100).forEach(function (thread) {
    thread.getMessages().forEach(function (m) {
      if (m.getDate().getTime() >= last - 60 * 1000 && done.indexOf(m.getId()) < 0 && !m.isInTrash()) messages.push(m);
    });
  });
  messages.sort(function (a, b) { return a.getDate() - b.getDate(); });

  let newest = last;
  for (const m of messages.slice(0, limit)) {
    if (Date.now() - started > 5 * 60 * 1000) break; // Apps Script 6분 제한
    const id = m.getId();
    let status = send_(m, secret);
    if (status === 'retry') {
      // 서버 · AI가 바쁨: 다음 실행 때 여기서부터. 같은 메일이 3번 넘게 실패하면 건너뛴다
      fails[id] = (fails[id] || 0) + 1;
      if (fails[id] < 3) break;
      status = 'skip';
    }
    delete fails[id];
    done.push(m.getId());
    newest = Math.max(newest, m.getDate().getTime());
    if (status === 'applied' || status === 'review') m.getThread().addLabel(label);
  }
  props.setProperty('LAST_TIME', String(newest));
  props.setProperty('DONE_IDS', JSON.stringify(done.slice(-300)));
  props.setProperty('FAILS', JSON.stringify(fails));
}

function send_(m, secret) {
  let body = m.getPlainBody() || '';
  const attachments = [];
  const skipped = [];
  let budget = ATTACH_BUDGET;
  m.getAttachments({ includeInlineImages: false }).forEach(function (a) {
    const name = a.getName() || '';
    let type = (a.getContentType() || '').toLowerCase();
    if (/\\.pdf$/i.test(name)) type = 'application/pdf';
    const size = a.getSize();
    if (/\\.ics$/i.test(name) || type.indexOf('text/calendar') === 0) {
      body += '\\n\\n[캘린더 첨부]\\n' + a.getDataAsString().slice(0, 4000);
      return;
    }
    const pkpass = /\\.pkpass$/i.test(name);
    if (!pkpass && !READABLE.test(type)) return;
    if (!pkpass && type.indexOf('image/') === 0 && size < MIN_IMAGE) return;
    if (attachments.length >= MAX_FILES || size > budget) {
      skipped.push(name + ' (' + Math.round(size / 1024) + 'KB)');
      return;
    }
    budget -= size;
    attachments.push({ name: name, mimeType: pkpass ? 'application/vnd.apple.pkpass' : type, data: Utilities.base64Encode(a.getBytes()) });
  });
  if (skipped.length) body += '\\n\\n[너무 커서 보내지 못한 첨부] ' + skipped.join(', ');
  const payload = {
    id: m.getId(),
    from: m.getFrom(),
    subject: m.getSubject(),
    date: m.getDate().toISOString(),
    body: body.slice(0, 50000),
    attachments: attachments,
  };
  let res;
  try {
    res = UrlFetchApp.fetch(ENDPOINT, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + secret },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
  } catch (e) {
    console.warn('연결 실패', e);
    return 'retry';
  }
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code === 200) {
    const json = JSON.parse(text);
    console.log(json.status, m.getSubject(), '→', json.summary, (json.lines || []).join(' / '));
    return json.status;
  }
  console.warn(code, m.getSubject(), text.slice(0, 200));
  if (code === 401) throw new Error('연동 키가 맞지 않아요. 스크립트 속성 GUSEUL_SECRET을 확인해주세요.');
  return code >= 500 || code === 409 || code === 429 ? 'retry' : 'skip';
}
`;
}
