import { test, expect } from '@playwright/test'

test.describe('Auth flow', () => {
  test('shows login form when visiting /test unauthenticated', async ({ page }) => {
    await page.goto('/test/')
    await expect(page.getByRole('heading', { name: 'Test Company' })).toBeVisible()
    await expect(page.getByPlaceholder('Password')).toBeVisible()
  })

  test('logs in with correct credentials and shows company content', async ({ page }) => {
    const password = process.env.TEST_SUPABASE_PASSWORD
    const hasRealCreds = !!password && password !== 'YOUR_TEST_PASSWORD'
    test.skip(!hasRealCreds, 'TEST_SUPABASE_PASSWORD not configured in .env.test')

    await page.goto('/test/')
    await page.getByPlaceholder('Password').fill(password || '')
    await page.keyboard.press('Enter')

    await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('tab', { name: 'Parade State' })).toBeVisible()
  })

  test('after login, logout shows login form again', async ({ page }) => {
    const password = process.env.TEST_SUPABASE_PASSWORD
    const hasRealCreds = !!password && password !== 'YOUR_TEST_PASSWORD'
    test.skip(!hasRealCreds, 'TEST_SUPABASE_PASSWORD not configured in .env.test')

    // Log in first
    await page.goto('/test/')
    await page.getByPlaceholder('Password').fill(password || '')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible({ timeout: 15000 })

    // Log out from the global nav
    await page.getByRole('button', { name: 'Sign Out' }).click()

    await expect(page.getByRole('heading', { name: 'Test Company' })).toBeVisible({ timeout: 10000 })
  })
})
