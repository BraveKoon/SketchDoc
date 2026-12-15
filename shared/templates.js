// Free templates. Plain editor HTML; `{{date}}` is replaced with today's date when a document is created.
// [대괄호] 로 된 자리는 Tab 키로 차례로 옮겨 가며 바로 덮어쓸 수 있어요.
import { formatKoreanDate } from './text.js';

export const TEMPLATES = [
  {
    id: 'blank', name: '빈 문서', icon: '📄', desc: '아무것도 없는 새 문서에서 시작해요',
    html: '<p><br></p>',
  },
  {
    id: 'report', name: '보고서', icon: '📊', desc: '요약·본문·결론이 갖춰진 업무 보고서',
    html: `<h1>[보고서 제목]</h1>
<p>작성자: [이름] · 작성일: {{date}}</p>
<nav class="toc" data-toc="1" contenteditable="false"></nav>
<h2>1. 요약</h2>
<p>[핵심 내용을 서너 문장으로 요약해 주세요.]</p>
<h2>2. 배경과 목적</h2>
<p>[이 보고서를 쓰게 된 배경과 목적을 적어 주세요.]</p>
<h2>3. 현황 분석</h2>
<table><tbody><tr><th>항목</th><th>현재</th><th>목표</th><th>비고</th></tr><tr><td>[항목 1]</td><td>[값]</td><td>[값]</td><td></td></tr><tr><td>[항목 2]</td><td>[값]</td><td>[값]</td><td></td></tr></tbody></table>
<h2>4. 결과 및 논의</h2>
<ul><li>[주요 결과 1]</li><li>[주요 결과 2]</li><li>[주요 결과 3]</li></ul>
<h2>5. 결론 및 제안</h2>
<p>[결론과 다음에 할 일을 적어 주세요.]</p>
<h3>참고 자료</h3>
<ol><li>[자료 이름 또는 링크]</li></ol>`,
  },
  {
    id: 'minutes', name: '회의록', icon: '📝', desc: '안건·결정 사항·할 일을 한눈에 정리',
    html: `<h1>[회의 이름] 회의록</h1>
<table><tbody><tr><th>일시</th><td>{{date}} [시간]</td></tr><tr><th>장소</th><td>[장소 또는 온라인 링크]</td></tr><tr><th>참석자</th><td>[이름, 이름, 이름]</td></tr><tr><th>작성자</th><td>[이름]</td></tr></tbody></table>
<h2>안건</h2>
<ol><li>[안건 1]</li><li>[안건 2]</li></ol>
<h2>논의 내용</h2>
<ul><li>[논의한 내용을 적어 주세요.]</li><li>[의견이 나뉜 부분은 입장을 함께 적어 두면 좋아요.]</li></ul>
<h2>결정 사항</h2>
<ul><li>[결정된 내용]</li></ul>
<h2>할 일</h2>
<table><tbody><tr><th>할 일</th><th>담당</th><th>기한</th></tr><tr><td>[할 일]</td><td>[이름]</td><td>[날짜]</td></tr><tr><td></td><td></td><td></td></tr></tbody></table>
<h2>다음 회의</h2>
<p>[날짜와 주제]</p>`,
  },
  {
    id: 'resume', name: '이력서', icon: '👤', desc: '경력·학력·기술을 깔끔하게 정리',
    html: `<h1>[이름]</h1>
<p>[희망 직무] · [전화번호] · [이메일] · [거주 지역]</p>
<h2>자기소개</h2>
<p>[나를 소개하는 두세 문장을 적어 주세요. 어떤 일을 해 왔고 앞으로 무엇을 하고 싶은지 담아 보세요.]</p>
<h2>경력</h2>
<h3>[회사 이름] · [직책]</h3>
<p>[2022.03 – 현재]</p>
<ul><li>[맡은 일과 성과를 숫자와 함께 적어 주세요.]</li><li>[성과 2]</li></ul>
<h3>[회사 이름] · [직책]</h3>
<p>[2019.01 – 2022.02]</p>
<ul><li>[맡은 일과 성과]</li></ul>
<h2>학력</h2>
<ul><li>[학교 이름] [전공] · [입학 – 졸업]</li></ul>
<h2>기술</h2>
<ul><li>[기술 또는 도구] — [숙련도·경험]</li><li>[기술 또는 도구]</li></ul>
<h2>자격·수상</h2>
<ul><li>[자격증·수상 이름] · [취득 연도]</li></ul>`,
  },
  {
    id: 'letter', name: '편지', icon: '✉️', desc: '안부·감사·공식 편지 어디에나',
    html: `<p style="text-align:right">{{date}}</p>
<p>[받는 분] 님께</p>
<p><br></p>
<p>안녕하세요, [보내는 사람]입니다.</p>
<p>[안부 인사를 먼저 적어 보세요. 계절이나 요즘 근황 이야기도 좋아요.]</p>
<p>[전하고 싶은 이야기를 적어 주세요. 한 문단에 한 가지 내용을 담으면 읽기 편해요.]</p>
<p>[마무리 인사와 바라는 점을 적어 주세요.]</p>
<p><br></p>
<p>감사합니다.</p>
<p style="text-align:right">[보내는 사람] 드림</p>`,
  },
];

export function templateHtml(id, date = new Date()) {
  const t = TEMPLATES.find((x) => x.id === id) || TEMPLATES[0];
  return t.html.replace(/\{\{date\}\}/g, formatKoreanDate(date));
}
