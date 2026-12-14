// i18n-ignore-file — Google OAuth 심사용 공개 법적 쪽(홈·개인정보처리방침) — 영어판은 따로 검토해 만든다(open-items)
// otto-api.akadia.app 의 공개 정적 페이지 (Access 없음).
// Google OAuth 동의 화면을 프로덕션으로 두려면 홈페이지·개인정보처리방침 URL 이 필요하다(모모 MILESTONES M2 #2 — U03 에서 이름만 OTTO 로).
// 웹앱(otto.akadia.app)은 전부 Access 뒤라서 여기에 둔다. 앱 기능·데이터는 없다.

const page = (title: string, body: string) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { --bg: #eef1f5; --ink: #1b2130; --soft: #5d6577; --plum: #5b4a8a; color-scheme: light dark; }
  @media (prefers-color-scheme: dark) { :root { --bg: #151a24; --ink: #e6e9ef; --soft: #9aa2b3; --plum: #b7a6e8; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.7 system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif; word-break: keep-all; }
  main { max-width: 40rem; margin: 0 auto; padding: 48px 16px 64px; }
  h1 { font-size: 1.6rem; color: var(--plum); margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 32px 0 6px; }
  p, li { margin: 0 0 8px; }
  .soft { color: var(--soft); }
  a { color: var(--plum); }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

export const HOME_HTML = page(
  "OTTO",
  `<h1>OTTO</h1>
<p class="soft">한 사람만 쓰는 개인 비서</p>
<p>OTTO 는 운영자 본인이 자기 컴퓨터에서 돌리는 개인 비서 프로그램입니다. 운영자의 Google 캘린더·Tasks·Gmail·Drive 를 읽고, 운영자가 승인한 경우에만 일정·할 일·메일·파일을 만들거나 바꿉니다.</p>
<p>다른 사람은 가입하거나 사용할 수 없습니다.</p>
<p><a href="/privacy">개인정보처리방침</a></p>`,
);

export const PRIVACY_HTML = page(
  "OTTO 개인정보처리방침",
  `<h1>개인정보처리방침</h1>
<p class="soft">OTTO — 2026년 12월 8일 시행</p>

<h2>누가 쓰나</h2>
<p>OTTO 는 운영자 한 사람만 쓰는 개인용 프로그램입니다. Google 계정 연결은 운영자 본인 계정 하나만 허용되며, 다른 계정으로 연결하면 거부하고 받은 토큰을 즉시 취소합니다.</p>

<h2>어떤 Google 데이터를 쓰나</h2>
<ul>
  <li>Google 캘린더: 일정 조회, 그리고 운영자가 승인한 일정 만들기·바꾸기·지우기</li>
  <li>Google Tasks: 할 일 조회, 승인한 할 일 추가·수정·완료·삭제</li>
  <li>Gmail: 메일 검색·읽기, 승인한 메일 초안 작성과 발송</li>
  <li>Google Drive: 파일 검색·읽기, 운영자가 승인한 파일 만들기와 고치기(스프레드시트는 줄 더하기·칸 고치기)</li>
</ul>

<h2>어떻게 쓰나</h2>
<p>운영자가 OTTO 에게 질문하거나 부탁할 때, 그 답을 만드는 데 필요한 만큼만 읽습니다. 외부에 쓰는 행동(메일 발송, 일정 변경 등)은 운영자가 화면에서 승인해야 실행되며, 모든 쓰기 행동은 운영자 컴퓨터의 감사 로그에 남습니다.</p>
<p>답을 만들기 위해, 읽은 내용 중 필요한 부분이 대화와 함께 Anthropic 의 Claude 모델로 전송되어 처리됩니다. 그 밖의 제3자에게는 보내지 않습니다.</p>
<p>Google 사용자 데이터를 판매하거나, 광고에 쓰거나, AI 모델 학습용으로 제공하지 않습니다. Google API 에서 받은 정보의 사용과 다른 앱으로의 전송은 <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API 서비스 사용자 데이터 정책</a>(제한적 사용 요건 포함)을 따릅니다.</p>

<h2>어디에 저장하나</h2>
<p>Google 인증 토큰은 운영자 컴퓨터의 macOS 키체인에만 저장합니다. 대화 기록과 승인 기록은 운영자 컴퓨터의 로컬 데이터베이스에 저장합니다. 별도의 서버나 클라우드 저장소에 Google 데이터를 쌓지 않습니다.</p>

<h2>삭제</h2>
<p>OTTO 설정 화면에서 Google 연결을 끊으면 토큰을 Google 에 취소 요청하고 키체인에서 지웁니다. Google 계정의 "서드 파티 앱 및 서비스" 화면에서도 언제든 접근 권한을 취소할 수 있습니다.</p>`,
);
