import { expect, test, type Page } from '@playwright/test'

/** 章が2つある確認用の台本。playwright.config.ts が別ポートで配信する */
const URL = 'http://localhost:5198/'

const card = (page: Page) => page.locator('.wn-chapter-card')
const now = (page: Page) => page.locator('.wn-chapter-now')
const tap = async (page: Page) => {
  const box = (await page.locator('.wn-stage').boundingBox())!
  await page.locator('.wn-stage').click({ position: { x: box.width * 0.5, y: box.height * 0.2 } })
}
const waitBody = async (page: Page, text: string) => {
  await expect(page.locator('.wn-body')).toHaveText(text)
  await expect(page.locator('.wn-stage')).toHaveAttribute('data-phase', 'waiting')
}

test('章題が出てから本編に移り、左上とセーブ一覧に章が出る', async ({ page }) => {
  await page.goto(URL)
  await page.getByRole('button', { name: 'はじめから' }).click()

  // 章題。本文枠と左上の章はまだ出ない
  await expect(card(page)).toBeVisible()
  await expect(card(page)).toContainText('第一章')
  await expect(card(page)).toContainText('棚の奥')
  await expect(page.locator('.wn-messagebox')).toHaveCount(0)
  await expect(now(page)).toHaveCount(0)
  await expect(page.locator('.wn-bar')).toHaveCount(0)

  // 放っておいても本編に移る
  await waitBody(page, '「よし。やりますか」')
  await expect(card(page)).toBeHidden()
  await expect(now(page)).toHaveText('第一章　棚の奥')

  // 第二章はクリックで飛ばす
  await tap(page)
  await waitBody(page, '引き出しが閉まった。')
  await tap(page)
  await expect(card(page)).toContainText('千尋という名前')
  await expect(page.locator('.wn-messagebox')).toHaveCount(0)
  await tap(page)
  await waitBody(page, '雨は夕方から降りだした。')
  await expect(card(page)).toBeHidden()
  await expect(now(page)).toHaveText('第二章　千尋という名前')

  // セーブ一覧は章と場所を分けて出す
  await page.getByRole('button', { name: 'セーブ' }).click()
  const slot = page.locator('.wn-slot').nth(1)
  await slot.click()
  await page.getByRole('button', { name: 'ロード' }).click()
  await expect(slot.locator('.wn-slot-chapter')).toHaveText('第二章　千尋という名前')
  await expect(slot.locator('.wn-slot-scene')).toHaveText('雨の夜の待合室')

  // 読み直してロードすると、章題は出ずに左上だけ戻る
  await page.reload()
  await page.getByRole('button', { name: 'つづきから' }).click()
  await slot.click()
  await waitBody(page, '雨は夕方から降りだした。')
  await expect(card(page)).toBeHidden()
  await expect(now(page)).toHaveText('第二章　千尋という名前')

  // 空の > で伏せた行に、主人公の名札は付かない
  await tap(page)
  await waitBody(page, '「千尋へ」。')
  await expect(page.locator('.wn-speaker')).toHaveCount(0)
})
