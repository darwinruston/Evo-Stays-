// The extra yes or no questions a property can ask its cleaner at check-out
// (see PropertyQuestion in schema.prisma).

export const QUESTION_MAX = 150;
export const QUESTIONS_PER_PROPERTY_MAX = 10;

// The form field a question's answer comes in under.
export function questionField(questionId: string): string {
  return `question-${questionId}`;
}
