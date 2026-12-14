import { expect, Page, test } from '@playwright/test'
import surveyOptions from '../src/assets/surveyOptions.json' with { type: 'json' }
import Papa from 'papaparse'
import { getNormalValues, getWeight } from '../src/utils/graph'
import { disableEmptyQuestions, getQuestionTitle, isCellAValidAnswer } from '../src/utils/survey'
import { QuestionItem, SurveyMetaBase, SurveyRow, WeightName } from '../src/types/survey'

const PRODUCTION_HOST = 'socsci5.tau.ac.il'

// The tutorial dialog opens on a browser's first visit; most tests start past it.
test.beforeEach(async ({ page }, testInfo) => {
    if (testInfo.title.includes('first visit')) return
    await page.addInitScript(() => window.localStorage.setItem('hasVisited', 'true'))
})

async function selectOption(page: Page, comboboxLabel: string, optionName: string) {
    const combobox = page.getByRole('combobox', { name: comboboxLabel })
    await combobox.click()
    await combobox.fill(optionName)
    await page.getByRole('option', { name: optionName, exact: true }).click()
}

async function openSurvey(page: Page, title: string) {
    await page.goto('/')
    await selectOption(page, 'Select survey', title)
    await expect(page.getByRole('combobox', { name: 'Select question for X Axis' })).toBeVisible()
}

// Picks the first enabled question in the X/Y dropdown and returns its label
async function selectFirstQuestion(page: Page, comboboxLabel: string, skip = 0): Promise<string> {
    await page.getByRole('combobox', { name: comboboxLabel }).click()
    const option = page.locator('[role="option"]:not([aria-disabled="true"])').nth(skip)
    const label = (await option.textContent()) ?? ''
    await option.click()
    return label
}

async function responsesCount(page: Page): Promise<number> {
    const text = await page.locator('.responses-sum').textContent()
    return Number(text)
}

test.describe('app shell', () => {
    test('shows the tutorial on the first visit only', async ({ page }) => {
        await page.goto('/')
        const tutorial = page.getByRole('dialog', { name: 'How to use the interactive interface?' })
        await expect(tutorial).toBeVisible()
        await tutorial.getByRole('button', { name: 'Got it!' }).click()
        await expect(tutorial).toBeHidden()

        await page.reload()
        await expect(page.getByRole('combobox', { name: 'Select survey' })).toBeVisible()
        await expect(tutorial).toBeHidden()
    })

    test('loads and serves everything from the container itself', async ({ page }) => {
        const externalAppRequests: string[] = []
        const pageErrors: string[] = []
        page.on('request', (req) => { if (new URL(req.url()).host === PRODUCTION_HOST) externalAppRequests.push(req.url()) })
        page.on('pageerror', (err) => pageErrors.push(err.message))

        await page.goto('/')
        await expect(page).toHaveTitle('INES Data Playground')
        await expect(page.getByRole('heading', { name: /Israel National Election Studies/ })).toBeVisible()
        await expect(page.getByRole('combobox', { name: 'Select survey' })).toBeVisible()

        expect(externalAppRequests).toEqual([])
        expect(pageErrors).toEqual([])
    })

    test('lists every survey', async ({ page }) => {
        await page.goto('/')
        await page.getByRole('combobox', { name: 'Select survey' }).click()
        const options = page.getByRole('option')
        await expect(options).toHaveCount(surveyOptions.length)
        await expect(options).toHaveText(surveyOptions.map(({ title }) => title))
    })
})

test.describe('survey data', () => {
    for (const { id, title } of surveyOptions) {
        test(`${id}: loads and plots a bar chart`, async ({ page }) => {
            const failedRequests: string[] = []
            const pageErrors: string[] = []
            page.on('response', (res) => { if (!res.ok()) failedRequests.push(`${res.status()} ${res.url()}`) })
            page.on('pageerror', (err) => pageErrors.push(err.message))

            await openSurvey(page, title)

            const question = await selectFirstQuestion(page, 'Select question for X Axis')
            expect(question).not.toMatch(/^null \/|\/ null$/)

            await expect(page.locator('.graph-container')).toBeVisible()
            await expect(page.locator('#graph svg').first()).toBeVisible()
            await expect.poll(() => responsesCount(page)).toBeGreaterThan(0)

            // The number of responses matches a count made straight from the files the container serves
            const expected = await expectedResponses(page, id)
            expect(question).toBe(expected.title)
            expect(await responsesCount(page)).toBe(expected.count({ includeDontKnow: true, sector: 'all' }))

            expect(failedRequests).toEqual([])
            expect(pageErrors).toEqual([])
        })
    }
})

test.describe('filters', () => {
    test('"Don\'t know" toggle and sector filter change the number of responses as the data says', async ({ page }) => {
        await openSurvey(page, '2025 Survey')
        await selectFirstQuestion(page, 'Select question for X Axis')
        const expected = await expectedResponses(page, '2025')
        await expect.poll(() => responsesCount(page)).toBe(expected.count({ includeDontKnow: true, sector: 'all' }))

        await page.getByTitle('Open filters menu').click()
        await page.getByLabel('Include "Don\'t know" answers').click()
        await expect.poll(() => responsesCount(page)).toBe(expected.count({ includeDontKnow: false, sector: 'all' }))

        for (const sector of ['jews', 'arabs'] as const) {
            await page.getByRole('button', { name: sector === 'jews' ? 'Jews' : 'Arabs' }).click()
            await expect.poll(() => responsesCount(page)).toBe(expected.count({ includeDontKnow: false, sector }))
        }
    })
})

// Recounts the responses for the first selectable question of a survey, from the raw
// CSV and metadata the container serves: rows with an answer and a non-zero weight.
// The sector count also checks the respondent's sector column, which the app relies
// on the weight columns for (other-sector rows have an empty weight).
async function expectedResponses(page: Page, id: string) {
    const get = (path: string) => page.request.get(`/${path}`.replace(id, encodeURIComponent(id)))
    const [csv, meta, items] = await Promise.all([
        get(`surveys_data/${id}.csv`).then((r) => r.text()),
        get(`surveys_meta/${id}.json`).then((r) => r.json() as Promise<SurveyMetaBase>),
        get(`question_items/${id}.json`).then((r) => r.json() as Promise<QuestionItem[]>),
    ])
    const rows = Papa.parse<SurveyRow>(csv, { header: true, skipEmptyLines: true }).data
    const question = disableEmptyQuestions(items, rows).find((item) => !item.disabled)!
    const answers = rows.map((row) => row[question.questionSurveyId]).filter(isCellAValidAnswer)
    const normalAnswers = new Set(getNormalValues([...new Set(answers)]))

    const count = ({ includeDontKnow, sector }: { includeDontKnow: boolean; sector: WeightName }) => rows.filter((row) => {
        const answer = row[question.questionSurveyId]
        if (!isCellAValidAnswer(answer)) return false
        if (!includeDontKnow && !normalAnswers.has(answer)) return false
        return !!getWeight({ row, weightName: sector, surveyWeights: meta.weights, sectorFieldName: meta.sectorFieldName })
    }).length

    return { title: getQuestionTitle(question.englishDescription, question.questionHebrewDescription), count }
}

test.describe('charts', () => {
    test('bubble chart for two questions, and swapping axes', async ({ page }) => {
        await openSurvey(page, '2025 Survey')
        const xQuestion = await selectFirstQuestion(page, 'Select question for X Axis')
        await expect.poll(() => responsesCount(page)).toBeGreaterThan(0)
        const barN = await responsesCount(page)

        const yQuestion = await selectFirstQuestion(page, 'Select question for Y Axis', 1)
        await expect(page.locator('#graph svg').first()).toBeVisible()
        await expect.poll(() => responsesCount(page)).toBeGreaterThan(0)
        expect(await responsesCount(page)).toBeLessThanOrEqual(barN)

        // Swapping axes keeps the same respondents
        const bubbleN = await responsesCount(page)
        await page.getByRole('button', { name: 'Swap X and Y axes' }).first().click()
        await expect(page.getByRole('combobox', { name: 'Select question for X Axis' })).toHaveValue(yQuestion)
        await expect(page.getByRole('combobox', { name: 'Select question for Y Axis' })).toHaveValue(xQuestion)
        await expect.poll(() => responsesCount(page)).toBe(bubbleN)
    })

    test('changing the survey resets the selected questions', async ({ page }) => {
        await openSurvey(page, '2022 Survey')
        await selectFirstQuestion(page, 'Select question for X Axis')
        await expect(page.locator('.graph-container')).toBeVisible()

        await page.getByRole('combobox', { name: 'Select survey' }).click()
        await selectOption(page, 'Select survey', '2021 Survey')
        await expect(page.getByRole('combobox', { name: 'Select question for X Axis' })).toHaveValue('')
        await expect(page.locator('.graph-container')).toHaveCount(0)
    })
})

test.describe('question list', () => {
    test('questions without any data are disabled (1988-panel "panel")', async ({ page }) => {
        await openSurvey(page, '1988* Survey (1987 Phase 2/2)')
        const xAxis = page.getByRole('combobox', { name: 'Select question for X Axis' })
        await xAxis.click()
        await xAxis.fill('panel')
        await expect(page.getByRole('option', { name: 'panel / פאנל' })).toHaveAttribute('aria-disabled', 'true')
    })
})
