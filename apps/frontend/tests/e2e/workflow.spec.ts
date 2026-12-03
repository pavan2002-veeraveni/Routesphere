import { expect, test } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const shotsDir = path.resolve(__dirname, '../../../../docs/screenshots');

test.describe('RouteSphere End-to-End Acceptance Flow', () => {
  test('dispatcher logs in, views dashboard, shipments, fleet, tracking, and analytics with screenshots', async ({ page }) => {
    fs.mkdirSync(shotsDir, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/login');
    await expect(page.getByText('Sign in to RouteSphere')).toBeVisible();
    await page.screenshot({ path: path.join(shotsDir, '01-login.png') });

    await page.getByRole('button', { name: 'Dispatcher' }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Operations Control Tower')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Total Shipments')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shotsDir, '02-dashboard.png') });

    await page.getByRole('link', { name: 'Shipments' }).first().click();
    await expect(page).toHaveURL(/\/shipments/);
    await expect(page.getByText('RS-2026-0001')).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(shotsDir, '03-shipments.png') });

    await page.getByRole('link', { name: 'Fleet Vehicles' }).first().click();
    await expect(page).toHaveURL(/\/fleet/);
    await expect(page.getByText('RS-TRK-101')).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(shotsDir, '04-fleet.png') });

    await page.getByRole('link', { name: 'Live Tracking' }).first().click();
    await expect(page).toHaveURL(/\/tracking/);
    await expect(page.getByText('Real-Time GPS Tracking & Telemetry')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shotsDir, '05-tracking.png') });

    await page.getByRole('link', { name: 'Analytics' }).first().click();
    await expect(page).toHaveURL(/\/analytics/);
    await expect(page.getByText('Logistics Analytics & Reports')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shotsDir, '06-analytics.png') });
  });
});
