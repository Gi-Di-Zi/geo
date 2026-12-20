export const inquiryCategories = {
  question: '이용 문의',
  bug: '오류 신고',
  idea: '기능 제안',
  other: '기타',
}

export type InquiryCategory = keyof typeof inquiryCategories

export const inquiryMessageLimit = 3000
