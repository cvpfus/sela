export type QuestionSetId = 'behavioral' | 'introduction' | 'situational';

export interface InterviewQuestion {
  id: string;
  text: string;
}

export const QUESTION_SETS: Record<
  QuestionSetId,
  { title: string; description: string; questions: InterviewQuestion[] }
> = {
  introduction: {
    title: 'Introduction',
    description: 'Gentle openers to get comfortable speaking on camera.',
    questions: [
      { id: 'intro-1', text: 'Tell me a little about yourself — whatever feels comfortable to share.' },
      { id: 'intro-2', text: 'What is something you enjoyed learning recently?' },
      { id: 'intro-3', text: 'How do you like to prepare before an important conversation?' },
    ],
  },
  behavioral: {
    title: 'Behavioral',
    description: 'Past experiences — answer at your own pace.',
    questions: [
      { id: 'beh-1', text: 'Describe a time you worked with someone who had a different style than yours.' },
      { id: 'beh-2', text: 'Tell me about a goal you set and how you approached it.' },
      { id: 'beh-3', text: 'Share an example of when you asked for help. What happened next?' },
    ],
  },
  situational: {
    title: 'Situational',
    description: 'Hypothetical scenarios — no right or wrong answer.',
    questions: [
      { id: 'sit-1', text: 'If a deadline moved up suddenly, how might you adjust your plan?' },
      { id: 'sit-2', text: 'Imagine a teammate is stuck. How would you support them?' },
      { id: 'sit-3', text: 'If you disagreed with feedback, how could you respond respectfully?' },
    ],
  },
};