import { expect, test } from '@playwright/test';

test.describe('RouteSphere End-to-End Acceptance Flow', () => {
  test('login page renders demo role buttons and sign-in controls', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign in to RouteSphere')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dispatcher' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  });
});
