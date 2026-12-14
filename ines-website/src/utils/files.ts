// Data files live under the app's base URL: the production URL for the deployed
// build, or the site root for dev and locally built images (see vite.config.ts).
export function withBaseUrl(filename: string, baseUrl: string = import.meta.env.BASE_URL): string {
    return baseUrl.replace(/\/+$/, '') + '/' + filename.replace(/^\/+/, '')
}

export const fetchJson = async (filename: string): Promise<unknown> => {
    const response = await fetch(withBaseUrl(filename))
    if (!response.ok) throw new Error(`Failed to fetch JSON file ${filename} (${response.status})`)

    const json = await response.json()
    return json
}

export const fetchCSV = async (filename: string): Promise<string> => {
    const response = await fetch(withBaseUrl(filename))
    if (!response.ok) throw new Error(`Failed to fetch CSV file ${filename} (${response.status})`)

    const csv = await response.text()
    return csv
}
