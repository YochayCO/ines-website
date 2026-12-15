import { describe, expect, it } from 'vitest'
import { getBarGraphData } from './barGraph'
import { QuestionItem, Survey } from '../types/survey'
import { BarGraphConfig } from '../types/graph'

const x: QuestionItem = {
    id: 'q', questionSurveyId: 'q', questionHebrewDescription: 'שאלה', englishDescription: 'Question', type: 'category',
}

const survey: Survey = {
    meta: { id: 's', dataLink: '', questionItems: [x], weights: { all: 'w', jews: 'w', arabs: 'w' } },
    data: [
        { q: '1. Yes', w: '1' },
        { q: '1. Yes', w: '2' },
        { q: '2. No', w: '1' },
        { q: '9. Refused', w: '4' },
        { q: '', w: '5' },
    ],
}

const config = (overrides: Partial<BarGraphConfig> = {}): BarGraphConfig => ({
    isSpecialDisplayed: false, disabledXAnswers: [], weightName: 'all', ...overrides,
})

describe('getBarGraphData', () => {
    it('computes weighted percentages of normal answers', () => {
        const { data, meta } = getBarGraphData({ survey, x }, config())
        expect(data.map(({ group, value, effectiveN, id }) => ({ group, value, effectiveN, id }))).toEqual([
            { group: 'Yes', value: '75.00', effectiveN: 2, id: 'normal' },
            { group: 'No', value: '25.00', effectiveN: 1, id: 'normal' },
        ])
        expect(meta.numOfEffectiveResponses).toBe(3)
    })

    it('includes special answers when asked to', () => {
        const { data, meta } = getBarGraphData({ survey, x }, config({ isSpecialDisplayed: true }))
        expect(data.map((d) => [d.group, d.value, d.id])).toEqual([
            ['Yes', '37.50', 'normal'],
            ['No', '12.50', 'normal'],
            ['Refused', '50.00', 'special'],
        ])
        expect(meta.numOfEffectiveResponses).toBe(4)
    })

    it('leaves disabled answers out of the percentages', () => {
        const { data, meta } = getBarGraphData({ survey, x }, config({ disabledXAnswers: ['No'] }))
        expect(data.map((d) => [d.group, d.value, d.disabledIndicator])).toEqual([
            ['Yes', '100.00', 0],
            ['No', 0, 1],
        ])
        expect(meta.numOfEffectiveResponses).toBe(2)
    })

    it('counts every row equally when the survey has no weights', () => {
        const unweighted: Survey = { ...survey, meta: { ...survey.meta, weights: undefined } }
        const { data } = getBarGraphData({ survey: unweighted, x }, config())
        expect(data.map((d) => d.value)).toEqual(['66.67', '33.33'])
    })
})
