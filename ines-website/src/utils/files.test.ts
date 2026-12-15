import { describe, expect, it } from 'vitest'
import { withBaseUrl } from './files'

describe('withBaseUrl', () => {
    it('keeps the production URL used by the deployed build', () => {
        expect(withBaseUrl('/surveys_data/2025.csv', 'https://socsci5.tau.ac.il/playground/'))
            .toBe('https://socsci5.tau.ac.il/playground/surveys_data/2025.csv')
    })

    it('serves from the site root for local images', () => {
        expect(withBaseUrl('/surveys_meta/2019-04.json', '/')).toBe('/surveys_meta/2019-04.json')
    })

    it('handles relative and empty bases', () => {
        expect(withBaseUrl('/question_items/1987-panel.json', './')).toBe('./question_items/1987-panel.json')
        expect(withBaseUrl('/question_items/1988.json', '')).toBe('/question_items/1988.json')
    })

    it('does not double slashes', () => {
        expect(withBaseUrl('surveys_data/1984.csv', '/playground//')).toBe('/playground/surveys_data/1984.csv')
    })
})
