// Export formats offered in the UI (kept separate from convert.js so the editor does not bundle pdf/docx code).
export const EXPORT_FORMATS = [
  { id: 'docx', label: 'Word 문서', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', hint: 'Word·한글·Google 문서에서 열고 고칠 수 있어요' },
  { id: 'pdf', label: 'PDF', ext: 'pdf', mime: 'application/pdf', hint: '어디서나 똑같이 보이는 파일. 보내거나 인쇄할 때' },
  { id: 'md', label: 'Markdown', ext: 'md', mime: 'text/markdown', hint: '개발·메모 앱에서 쓰는 텍스트 형식' },
  { id: 'html', label: '웹 페이지', ext: 'html', mime: 'text/html', hint: '브라우저에서 바로 열리는 파일 하나' },
  { id: 'txt', label: '텍스트', ext: 'txt', mime: 'text/plain', hint: '서식 없이 글자만' },
];

