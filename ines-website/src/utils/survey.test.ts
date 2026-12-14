import { describe, expect, it } from 'vitest'
import { disableEmptyQuestions, getBarGraphAnswers, getQuestionTitle, isCellAValidAnswer, sortByRate } from './survey'
import { QuestionItem, Survey } from '../types/survey'

const question = (questionSurveyId: string): QuestionItem => ({
    id: questionSurveyId,
    questionSurveyId,
    questionHebrewDescription: 'שאלה',
    englishDescription: 'Question',
    type: 'category',
})

describe('sortByRate', () => {
    it('sorts numerically by rate, not as text', () => {
        expect(['10. ten', '2. two', '1. one'].sort(sortByRate)).toEqual(['1. one', '2. two', '10. ten'])
    })
})

describe('isCellAValidAnswer', () => {
    it('rejects empty and whitespace cells', () => {
        expect(isCellAValidAnswer('')).toBe(false)
        expect(isCellAValidAnswer('  ')).toBe(false)
        expect(isCellAValidAnswer(undefined)).toBe(false)
        expect(isCellAValidAnswer('1. Yes')).toBe(true)
    })
})

describe('getQuestionTitle', () => {
    it('joins English and Hebrew descriptions', () => {
        expect(getQuestionTitle('Vote', 'הצבעה')).toBe('Vote / הצבעה')
    })

    it('does not show "null" when the English description is missing', () => {
        expect(getQuestionTitle(null, 'מחוז')).toBe('מחוז')
        expect(getQuestionTitle('District', null)).toBe('District')
    })
})

describe('getBarGraphAnswers', () => {
    it('returns the distinct valid answers sorted by rate', () => {
        const survey: Survey = {
            meta: { id: 's', dataLink: '', questionItems: [] },
            data: [{ q: '2. No' }, { q: '1. Yes' }, { q: '' }, { q: '2. No' }, { q: '9. Refused' }],
        }
        expect(getBarGraphAnswers({ survey, x: question('q') })).toEqual(['1. Yes', '2. No', '9. Refused'])
    })
})

describe('disableEmptyQuestions', () => {
    it('disables questions that have no answers in the data', () => {
        const items = [question('a'), question('empty'), { ...question('off'), disabled: true }]
        const data = [{ a: '1. Yes', empty: '', off: '1' }, { a: '', empty: ' ', off: '' }]

        expect(disableEmptyQuestions(items, data).map((item) => [item.questionSurveyId, !!item.disabled])).toEqual([
            ['a', false],
            ['empty', true],
            ['off', true],
        ])
    })
})
