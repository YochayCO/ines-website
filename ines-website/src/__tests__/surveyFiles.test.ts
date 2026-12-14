// Checks that every survey offered in the survey dropdown has consistent files
// under public/: metadata, question items and (when present locally) the CSV.
// Survey CSVs are not in git, so the CSV checks are skipped where a file is missing.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import surveyOptions from '../assets/surveyOptions.json'
import { QuestionItem, SurveyMetaBase } from '../types/survey'

const PUBLIC_DIR = fileURLToPath(new URL('../../public', import.meta.url))
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

// Characters that cannot appear in a Windows file name (see the 2019/1987/1988 renames)
const WINDOWS_UNSAFE = /[<>:"/\\|?*]/

function readCsvHeader(path: string): string[] {
    const firstLine = readFileSync(path, 'utf8').split(/\r?\n/, 1)[0]
    const { data } = Papa.parse<string[]>(firstLine.replace(/^\uFEFF/, ''))
    return data[0].map((column) => column.trim())
}

const isEnabled = (item: QuestionItem) => !(item.disabled === true || String(item.disabled) === 'true')

describe('survey options', () => {
    it('have unique ids', () => {
        const ids = surveyOptions.map(({ id }) => id)
        expect(new Set(ids).size).toBe(ids.length)
    })
})

describe.each(surveyOptions.map(({ id }) => id))('survey %s', (id) => {
    const metaPath = join(PUBLIC_DIR, 'surveys_meta', `${id}.json`)
    const itemsPath = join(PUBLIC_DIR, 'question_items', `${id}.json`)
    const csvPath = join(PUBLIC_DIR, 'surveys_data', `${id}.csv`)

    it('has a Windows-safe id', () => {
        expect(id).not.toMatch(WINDOWS_UNSAFE)
    })

    it('has metadata whose id matches', () => {
        expect(existsSync(metaPath)).toBe(true)
        expect(readJson<SurveyMetaBase>(metaPath).id).toBe(id)
    })

    it('has question items', () => {
        expect(existsSync(itemsPath)).toBe(true)
        const items = readJson<QuestionItem[]>(itemsPath)
        expect(items.filter(isEnabled).length).toBeGreaterThan(0)
        for (const item of items) expect(item.questionSurveyId).toBeTruthy()
    })

    it.skipIf(!existsSync(csvPath))('has a CSV with every enabled question and weight column', () => {
        const columns = new Set(readCsvHeader(csvPath))
        const items = readJson<QuestionItem[]>(itemsPath)
        const meta = readJson<SurveyMetaBase>(metaPath)

        const missingQuestions = items.filter(isEnabled).map((item) => item.questionSurveyId).filter((col) => !columns.has(col))
        const missingWeights = Object.values(meta.weights ?? {}).filter((col) => !columns.has(col))

        expect(missingQuestions).toEqual([])
        expect(missingWeights).toEqual([])
        if (meta.weights?.jews || meta.weights?.arabs) {
            // The Jews/Arabs weight filters need the sector column
            expect(meta.sectorFieldName && columns.has(meta.sectorFieldName)).toBe(true)
        }
    })
})
