import { describe, expect, it } from 'vitest'
import { getLabel, getNormalValues, getRate, getRateAndLabel, getWeight } from './graph'

describe('getRateAndLabel', () => {
    it('splits "rate. label" answers', () => {
        expect(getRateAndLabel('1. Strongly agree')).toEqual(['1', 'Strongly agree'])
    })

    it('normalizes bidi marks and repeated whitespace', () => {
        expect(getRateAndLabel('2.‏  מסכים')).toEqual(['2', 'מסכים'])
    })

    it('returns the whole answer when there is no rate', () => {
        expect(getRateAndLabel('Tel Aviv')).toEqual(['Tel Aviv'])
    })
})

describe('getLabel / getRate', () => {
    it('uses the label when there is one', () => {
        expect(getLabel('3. Disagree')).toBe('Disagree')
        expect(getRate('3. Disagree')).toBe('3')
    })

    it('falls back to the rate as label', () => {
        expect(getLabel('42')).toBe('42')
    })
})

describe('getNormalValues', () => {
    it('drops special answers after a numerical jump', () => {
        const answers = ['1. Yes', '2. No', '8. Don\'t know', '9. Refused']
        expect(getNormalValues(answers)).toEqual(['1. Yes', '2. No'])
    })

    it('keeps all answers when the rates are consecutive', () => {
        const answers = ['3. c', '1. a', '2. b']
        expect(getNormalValues(answers)).toEqual(answers)
    })
})

describe('getWeight', () => {
    const row = { w_sample: '1.5', w_jews: '2', w_arabs: '', sector: '1. Jewish' }
    const surveyWeights = { all: 'w_sample', jews: 'w_jews', arabs: 'w_arabs' }

    it('is 1 when the survey has no weights', () => {
        expect(getWeight({ row, weightName: 'all' })).toBe(1)
    })

    it('reads the matching weight column', () => {
        expect(getWeight({ row, weightName: 'all', surveyWeights })).toBe(1.5)
        expect(getWeight({ row, weightName: 'jews', surveyWeights })).toBe(2)
    })

    it('zeroes rows from the other sector when a sector field is given', () => {
        expect(getWeight({ row, weightName: 'arabs', surveyWeights, sectorFieldName: 'sector' })).toBe(0)
        expect(getWeight({ row, weightName: 'jews', surveyWeights, sectorFieldName: 'sector' })).toBe(2)
    })
})
