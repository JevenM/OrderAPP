export type QuestionKind = '轻松版' | '走心版' | '深度版' | '自定义'
export type Question = { id: string; title: string; a: string; b: string; kind: QuestionKind }
export type QuizView = {
  question: Question | null
  myChoice: string | null
  peerChoice: string | null
  revealed: boolean
}
export type ChoiceMode = 'preset' | 'custom'
