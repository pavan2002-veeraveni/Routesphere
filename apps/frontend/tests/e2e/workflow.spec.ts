import { expect, test } from '@playwright/test';

test.describe('RouteSphere End-to-End Acceptance Flow', () => {
  test('dispatcher logs in, views dashboard, shipments, fleet, and analytics', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign in to RouteSphere')).toBeVisible();

    await page.getByRole('button', { name: 'Dispatcher' }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Operations Control Tower')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Total Shipments')).toBeVisible();

    await page.getByRole('link', { name: 'Shipments' }).first().click();
    await expect(page).toHaveURL(/\/shipments/);
    await expect(page.getByText('RS-2026-0001')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('link', { name: 'Fleet Vehicles' }).first().click();
    await expect(page).toHaveURL(/\/fleet/);
    await expect(page.getByText('RS-TRK-101')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('link', { name: 'Analytics' }).first().click();
    await expect(page).toHaveURL(/\/analytics/);
    await expect(page.getByText('Logistics Analytics & Reports')).toBeVisible({ timeout: 10_000 });
  });
});
