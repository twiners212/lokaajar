import crypto from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { ensureE2eDatabaseReady, ensureIsolatedE2eEnv } from "./helpers/e2e-db";
import {
  cleanupWcagFixtures,
  provisionWcagFixtures,
  type ProvisionedWcagFixtures,
} from "./helpers/e2e-wcag-db";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

type ThemeMode = "light" | "dark";

async function applyThemeMode(page: Page, mode: ThemeMode): Promise<void> {
  await page.emulateMedia({ colorScheme: mode });
  await page.evaluate((targetMode) => {
    try {
      window.localStorage.setItem("theme", targetMode);
    } catch {
      // Ignore storage access errors in restricted contexts
    }
    const root = document.documentElement;
    if (targetMode === "dark") {
      root.classList.add("dark");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    }
  }, mode);
  await page.waitForTimeout(220);

  const isDarkApplied = await page.evaluate(() =>
    document.documentElement.classList.contains("dark")
  );
  expect(isDarkApplied, `Expected <html> dark=${mode === "dark"}`).toBe(mode === "dark");
}

async function waitForPageReady(page: Page, waitForText?: RegExp | string): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  if (waitForText) {
    await expect(page.locator("body")).toContainText(waitForText, { timeout: 15_000 });
  }
  await page.waitForTimeout(250);
}

async function assertNoHorizontalOverflow(
  page: Page,
  screenLabel: string,
  failures: string[]
): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    failures.push(
      `[Horizontal Overflow] ${screenLabel}: scrollWidth=${metrics.scrollWidth}px > innerWidth=${metrics.innerWidth}px`
    );
  }
}

async function assertMinTouchTarget(
  locator: Locator,
  controlLabel: string,
  failures: string[],
  minWidth = 44,
  minHeight = 44
): Promise<void> {
  await expect(locator, `Expected visible touch control: ${controlLabel}`).toBeVisible();
  const box = await locator.boundingBox();
  if (!box) {
    failures.push(`[Touch Target Missing Box] ${controlLabel}: boundingBox() returned null`);
    return;
  }
  if (box.width < minWidth || box.height < minHeight) {
    failures.push(
      `[Touch Target <${minWidth}x${minHeight}] ${controlLabel}: size=${Math.round(box.width)}x${Math.round(box.height)}px`
    );
  }
}

async function assertOpaqueInReducedMotion(
  locator: Locator,
  elementLabel: string,
  failures: string[]
): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await expect(
    locator,
    `Expected visible element under reduced-motion: ${elementLabel}`
  ).toBeVisible();
  const result = await locator.evaluate((node) => {
    let cur: HTMLElement | null = node as HTMLElement;
    const lowOpacityAncestors: Array<{ tag: string; opacity: string }> = [];
    while (cur && cur !== document.documentElement) {
      const opacity = window.getComputedStyle(cur).opacity;
      if (Number.parseFloat(opacity) < 0.99) {
        lowOpacityAncestors.push({ tag: cur.tagName.toLowerCase(), opacity });
      }
      cur = cur.parentElement;
    }
    return {
      selfOpacity: window.getComputedStyle(node).opacity,
      lowOpacityAncestors,
    };
  });

  if (result.selfOpacity !== "1" || result.lowOpacityAncestors.length > 0) {
    failures.push(
      `[Reduced Motion Opacity] ${elementLabel}: selfOpacity=${result.selfOpacity}, lowOpacityAncestors=${JSON.stringify(result.lowOpacityAncestors)}`
    );
  }
}

async function runAxeAuditForScreen(
  page: Page,
  screenLabel: string,
  failures: string[],
  auditedRecords: Set<string>,
  waitForText?: RegExp | string
): Promise<void> {
  await waitForPageReady(page, waitForText);
  await assertNoHorizontalOverflow(page, screenLabel, failures);

  for (const mode of ["light", "dark"] as const) {
    await applyThemeMode(page, mode);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    auditedRecords.add(`${screenLabel} [${mode}]`);

    const blocking = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );

    if (blocking.length > 0) {
      const details = blocking
        .map((v) => {
          const nodes = v.nodes
            .map((n) => `    - ${n.target.join(" ")} :: ${n.failureSummary ?? ""}`)
            .join("\n");
          return `  [${v.impact?.toUpperCase()}] ${v.id} (${v.help}):\n${nodes}`;
        })
        .join("\n");
      failures.push(`${screenLabel} (${mode} mode):\n${details}`);
    }
  }
}

async function checkMobileTouchTargets(
  page: Page,
  screenLabel: string,
  failures: string[]
): Promise<void> {
  const interactiveLocators: Locator = page.locator(
    'button:visible, a[href]:visible, select:visible, textarea:visible, input:visible:not([type="hidden"]), [role="button"]:visible, [role="radio"]:visible'
  );
  const count = await interactiveLocators.count();
  expect(count, `Expected visible interactive elements on ${screenLabel}`).toBeGreaterThan(0);

  for (let i = 0; i < count; i += 1) {
    const el = interactiveLocators.nth(i);
    const info = await el.evaluate((node) => {
      const htmlEl = node as HTMLElement;
      let targetEl: HTMLElement = htmlEl;
      if (htmlEl.tagName === "INPUT" && (htmlEl as HTMLInputElement).type === "checkbox") {
        const wrappingLabel = htmlEl.closest("label");
        if (wrappingLabel) {
          targetEl = wrappingLabel;
        }
      }
      const rect = targetEl.getBoundingClientRect();
      return {
        tag: htmlEl.tagName.toLowerCase(),
        type: htmlEl.getAttribute("type") ?? "",
        testId: htmlEl.getAttribute("data-testid") ?? "",
        ariaLabel: htmlEl.getAttribute("aria-label") ?? "",
        text: (htmlEl.innerText || "").trim().slice(0, 40),
        width: rect.width,
        height: rect.height,
      };
    });

    if (info.width === 0 && info.height === 0) {
      continue;
    }

    if (info.width < 44 || info.height < 44) {
      failures.push(
        `[Touch Target <44x44] ${screenLabel}: <${info.tag}> testid="${info.testId}" aria="${info.ariaLabel}" text="${info.text}" size=${Math.round(info.width)}x${Math.round(info.height)}px`
      );
    }
  }
}

async function triggerHiddenVisibilityStrike(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as {
      __wcagVisibilityState?: DocumentVisibilityState;
      __wcagVisibilityPatched?: boolean;
    };
    if (!win.__wcagVisibilityPatched) {
      win.__wcagVisibilityState = "visible";
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => win.__wcagVisibilityState ?? "visible",
      });
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => win.__wcagVisibilityState === "hidden",
      });
      win.__wcagVisibilityPatched = true;
    }
    win.__wcagVisibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    win.__wcagVisibilityState = "visible";
  });
}

async function verifyFocusVisibleOnTab(
  page: Page,
  screenLabel: string,
  steps: number,
  failures: string[]
): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  let verifiedCount = 0;
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press("Tab");
    const check = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el === document.documentElement) {
        return { active: false, tag: "body", hasVisibleRing: false, detail: "no focus" };
      }
      const style = window.getComputedStyle(el);
      const outlineWidth = Number.parseFloat(style.outlineWidth || "0");
      const hasOutline = style.outlineStyle !== "none" && outlineWidth >= 1.5;
      const boxShadow = style.boxShadow || "none";
      const hasShadowRing = boxShadow !== "none" && !boxShadow.startsWith("none");
      return {
        active: true,
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || el.getAttribute("aria-label") || el.id || "").trim().slice(0, 30),
        hasVisibleRing: hasOutline || hasShadowRing,
        detail: `outline=${style.outlineStyle} ${style.outlineWidth}; shadow=${boxShadow}`,
      };
    });

    if (check.active) {
      verifiedCount += 1;
      if (!check.hasVisibleRing) {
        failures.push(
          `[Focus-Visible Missing] ${screenLabel} <${check.tag}> "${check.text}": ${check.detail}`
        );
      }
    }
  }
  expect(
    verifiedCount,
    `Expected keyboard Tab focusable controls on ${screenLabel}`
  ).toBeGreaterThan(0);
}

test.describe("TEST-008 #3 M7 WCAG 2.1 AA Audit (Light & Dark), Keyboard Nav & Mobile Touch Targets", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  let fixtures: ProvisionedWcagFixtures;

  test.beforeAll(async () => {
    ensureIsolatedE2eEnv(BASE_URL);
    await ensureE2eDatabaseReady();

    const runSuffix = crypto.randomUUID().slice(0, 8);
    fixtures = await provisionWcagFixtures(runSuffix);
    createdTenantIds.push(fixtures.tenantId);
    createdUserEmails.push(fixtures.adminEmail);
  });

  test.afterAll(async () => {
    const remaining = await cleanupWcagFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    expect(remaining.remainingTenants).toBe(0);
    expect(remaining.remainingUsers).toBe(0);
    expect(remaining.remainingExamSessions).toBe(0);
    expect(remaining.remainingGameSessions).toBe(0);
    expect(remaining.remainingPaymentTransactions).toBe(0);
    expect(remaining.remainingCurriculumDocs).toBe(0);
    expect(remaining.remainingGradebookCols).toBe(0);
    expect(remaining.remainingAttendanceSessions).toBe(0);
  });

  test("audits SCR-00 through SCR-13C across Light and Dark modes, Ctrl+K/Esc keyboard nav, focus-visible, and >=44px mobile touch targets", async ({
    browser,
    page,
  }, testInfo) => {
    test.slow();
    const failures: string[] = [];
    const auditedScreens = new Set<string>();
    const isDesktopProject = testInfo.project.name === "desktop";

    // =========================================================================
    // 1. Public & Auth Screens (SCR-00 & SCR-01) — audited in active viewport
    // =========================================================================
    await page.goto("/");
    await runAxeAuditForScreen(page, "SCR-00 /", failures, auditedScreens, /LokaAjar/i);

    if (!isDesktopProject) {
      // Mobile (375x812): LandingHeader hamburger menu (#landing-mobile-menu) + ComparisonSection stacked cards
      const landingMenuToggle = page.locator('header button[aria-controls="landing-mobile-menu"]');
      await expect(landingMenuToggle).toBeVisible();
      await expect(landingMenuToggle).toHaveAttribute("aria-expanded", "false");
      await assertMinTouchTarget(landingMenuToggle, "SCR-00 LandingHeader hamburger", failures);

      const landingMobileMenu = page.locator("#landing-mobile-menu");
      await expect(landingMobileMenu).toBeHidden();

      await landingMenuToggle.click();
      await expect(landingMenuToggle).toHaveAttribute("aria-expanded", "true");
      await expect(landingMobileMenu).toBeVisible();
      await assertNoHorizontalOverflow(page, "SCR-00 / (Mobile Menu Open)", failures);

      for (const linkPattern of [
        /^Masuk$/i,
        /^Fitur$/i,
        /^Perbandingan$/i,
        /^Harga Sekolah$/i,
        /^Tanya Jawab$/i,
      ]) {
        const navLink = landingMobileMenu.getByRole("link", { name: linkPattern });
        await expect(navLink).toBeVisible();
        await assertMinTouchTarget(
          navLink,
          `SCR-00 #landing-mobile-menu link ${linkPattern.source}`,
          failures
        );
      }

      // Clicking an anchor link closes #landing-mobile-menu cleanly
      await landingMobileMenu.getByRole("link", { name: /^Perbandingan$/i }).click();
      await expect(landingMobileMenu).toBeHidden();
      await expect(landingMenuToggle).toHaveAttribute("aria-expanded", "false");

      // ComparisonSection renders stacked cards cleanly on mobile without desktop table overflow
      const comparisonSection = page.locator("#perbandingan");
      await comparisonSection.scrollIntoViewIfNeeded();
      await expect(comparisonSection.locator("table")).toBeHidden();
      await expect(
        comparisonSection.getByText(/Prota, Promes, ATP, dan RPM/i).first()
      ).toBeVisible();
      await expect(comparisonSection.getByText(/Cara Manual Biasanya/i).first()).toBeVisible();
      await expect(comparisonSection.getByText(/Dengan LokaAjar/i).first()).toBeVisible();
      await assertNoHorizontalOverflow(page, "SCR-00 / (Mobile ComparisonSection)", failures);
    }

    await page.goto("/syarat-ketentuan");
    await runAxeAuditForScreen(
      page,
      "SCR-00 /syarat-ketentuan",
      failures,
      auditedScreens,
      /Syarat & Ketentuan/i
    );

    await page.goto("/kebijakan-privasi");
    await runAxeAuditForScreen(
      page,
      "SCR-00 /kebijakan-privasi",
      failures,
      auditedScreens,
      /Kebijakan Privasi/i
    );

    await page.goto("/daftar");
    await runAxeAuditForScreen(
      page,
      "SCR-01 /daftar",
      failures,
      auditedScreens,
      /Uji Coba 30 Hari/i
    );
    await expect(
      page
        .locator("h1")
        .filter({ hasText: /LokaAjar/i })
        .first()
    ).toBeVisible();

    await page.goto("/masuk");
    await runAxeAuditForScreen(
      page,
      "SCR-01 /masuk (Tab Masuk)",
      failures,
      auditedScreens,
      /Masuk ke Ruang Kerja/i
    );
    await expect(
      page
        .locator("h1")
        .filter({ hasText: /LokaAjar/i })
        .first()
    ).toBeVisible();
    await verifyFocusVisibleOnTab(page, "SCR-01 /masuk", 6, failures);

    await page.getByRole("tab", { name: /Daftar Sekolah/i }).click();
    await runAxeAuditForScreen(
      page,
      "SCR-01 /masuk (Tab Daftar)",
      failures,
      auditedScreens,
      /Uji Coba 30 Hari/i
    );

    await page.getByRole("tab", { name: /Gabung via Kode/i }).click();
    await runAxeAuditForScreen(
      page,
      "SCR-01 /masuk (Tab Kode)",
      failures,
      auditedScreens,
      /Kode Undangan Sekolah/i
    );

    // Reduced-motion verification on / and /masuk (GSAP matchMedia must leave elements at opacity: 1)
    const reducedMotionContext = await browser.newContext({
      viewport: isDesktopProject ? { width: 1280, height: 720 } : { width: 375, height: 812 },
      reducedMotion: "reduce",
    });
    try {
      const rmPage = await reducedMotionContext.newPage();
      await rmPage.emulateMedia({ reducedMotion: "reduce" });
      await rmPage.goto("/");
      await waitForPageReady(rmPage, /LokaAjar/i);

      await assertOpaqueInReducedMotion(
        rmPage
          .locator("h1")
          .filter({ hasText: /Ujian Anti-Curang/i })
          .first(),
        "Hero H1 (reduced-motion /)",
        failures
      );
      await assertOpaqueInReducedMotion(
        rmPage
          .getByRole("link", { name: /Ajukan Uji Coba Gratis 30 Hari/i })
          .or(rmPage.getByRole("button", { name: /Ajukan Uji Coba Gratis 30 Hari/i }))
          .first(),
        "Hero Primary CTA (reduced-motion /)",
        failures
      );
      await assertOpaqueInReducedMotion(
        rmPage.locator("#harga-sekolah h2"),
        "Pricing Heading (reduced-motion /)",
        failures
      );
      await assertOpaqueInReducedMotion(
        rmPage
          .locator("#harga-sekolah article")
          .filter({ hasText: /Paket Standar/i })
          .first(),
        "Pricing Featured Plan Card (reduced-motion /)",
        failures
      );

      await rmPage.goto("/masuk");
      await waitForPageReady(rmPage, /Masuk ke Ruang Kerja/i);
      await assertOpaqueInReducedMotion(
        rmPage
          .locator("h1")
          .filter({ hasText: /LokaAjar/i })
          .first(),
        "AuthPortal H1 (reduced-motion /masuk)",
        failures
      );
      await assertOpaqueInReducedMotion(
        rmPage.locator("#signin-email"),
        "SignIn Email Input (reduced-motion /masuk)",
        failures
      );
      await rmPage.getByRole("tab", { name: /Daftar Sekolah/i }).click();
      await assertOpaqueInReducedMotion(
        rmPage.locator("#register-institution-name"),
        "Register Institution Input (reduced-motion /masuk)",
        failures
      );
    } finally {
      await reducedMotionContext.close();
    }

    // =========================================================================
    // 2. Staff Desktop Screens (SCR-02 through SCR-11) & Keyboard Nav (Ctrl+K/Esc)
    // =========================================================================
    if (isDesktopProject) {
      await page.getByRole("tab", { name: /^Masuk$/i }).click();
      await page.locator("#signin-email").fill(fixtures.adminEmail);
      await page.locator("#signin-password").fill(fixtures.adminPassword);
      await page.getByRole("button", { name: /Masuk ke Ruang Kerja/i }).click();
      await page.waitForURL("**/beranda");

      // SCR-02: /beranda + Ctrl+K / Esc + focus-visible
      await runAxeAuditForScreen(page, "SCR-02 /beranda", failures, auditedScreens, /Beranda/i);
      await verifyFocusVisibleOnTab(page, "SCR-02 /beranda", 8, failures);

      // Ctrl+K opens CommandPalette, Esc closes it
      await page.keyboard.press("Control+k");
      const cmdDialog = page.getByRole("dialog");
      await expect(cmdDialog).toBeVisible();
      await expect(page.getByLabel("Cari perintah atau halaman")).toBeFocused();
      await runAxeAuditForScreen(
        page,
        "SCR-02 CommandPalette (Ctrl+K)",
        failures,
        auditedScreens,
        /Pencarian Cepat Ruang Kerja LokaAjar/i
      );
      await page.keyboard.press("Escape");
      await expect(cmdDialog).toBeHidden();

      // SCR-03: /pengaturan (all 5 SCHOOL_ADMIN tabs)
      for (const [tab, marker] of [
        ["identitas", /Identitas Sekolah/i],
        ["guru", /Daftar Akun Guru/i],
        ["kelas-siswa", /Manajemen Kelas/i],
        ["langganan", /Langganan & Kuota AI Sekolah/i],
        ["privasi", /Privasi & Keamanan Data Sekolah/i],
      ] as const) {
        await page.goto(`/pengaturan?tab=${tab}`);
        await runAxeAuditForScreen(
          page,
          `SCR-03 /pengaturan?tab=${tab}`,
          failures,
          auditedScreens,
          marker
        );
      }

      // SCR-07 Admin View: /ujian/pts-pas
      await page.goto("/ujian/pts-pas");
      await runAxeAuditForScreen(
        page,
        "SCR-07 /ujian/pts-pas",
        failures,
        auditedScreens,
        /PTS\/PAS/i
      );

      // Switch active role to TEACHER via UI Role Switcher for Curriculum, Bank Soal, Ujian, Analisis, Nilai, Permainan
      await page.getByRole("button", { name: /Peran:/i }).click();
      await page.getByRole("menuitem", { name: /Guru/i }).click();
      await expect(page.getByRole("button", { name: /Peran:\s*Guru/i })).toBeVisible();

      // SCR-04: /kurikulum/dokumen (seeded curriculum doc opened in editor)
      await page.goto(`/kurikulum/dokumen?docId=${fixtures.curriculumDocId}`);
      await runAxeAuditForScreen(
        page,
        "SCR-04 /kurikulum/dokumen",
        failures,
        auditedScreens,
        /RPM Fotosintesis WCAG/i
      );

      // SCR-05: /kurikulum/pustaka-bersama & /kurikulum/referensi-cp
      await page.goto("/kurikulum/pustaka-bersama");
      await runAxeAuditForScreen(
        page,
        "SCR-05 /kurikulum/pustaka-bersama",
        failures,
        auditedScreens,
        /RPM Fotosintesis WCAG/i
      );

      await page.goto("/kurikulum/referensi-cp");
      await runAxeAuditForScreen(
        page,
        "SCR-05 /kurikulum/referensi-cp",
        failures,
        auditedScreens,
        /Permendikdasmen/i
      );

      // SCR-06: /bank-soal
      await page.goto("/bank-soal");
      await runAxeAuditForScreen(
        page,
        "SCR-06 /bank-soal",
        failures,
        auditedScreens,
        /Bank Soal WCAG/i
      );

      // SCR-07 Teacher View: /ujian
      await page.goto("/ujian");
      await runAxeAuditForScreen(
        page,
        "SCR-07 /ujian",
        failures,
        auditedScreens,
        /Ujian Aktif WCAG/i
      );

      // SCR-08: /ujian/[id]/pantau (seeded OPEN exam session)
      await page.goto(`/ujian/${fixtures.openExamSessionId}/pantau`);
      await runAxeAuditForScreen(
        page,
        "SCR-08 /ujian/[id]/pantau",
        failures,
        auditedScreens,
        /Mengerjakan/i
      );

      // SCR-09: /analisis (seeded CLOSED exam results & CTT analysis)
      await page.goto(`/analisis?sessionId=${fixtures.closedExamSessionId}`);
      await runAxeAuditForScreen(
        page,
        "SCR-09 /analisis (Rekap)",
        failures,
        auditedScreens,
        /Ujian Selesai CTT/i
      );
      await page.getByRole("tab", { name: /Analisis Butir Soal/i }).click();
      await runAxeAuditForScreen(
        page,
        "SCR-09 /analisis (Analisis Butir Soal)",
        failures,
        auditedScreens,
        /Pakai Lagi|Perbaiki|Ganti/i
      );
      await page.getByRole("tab", { name: /Remedial & Pengayaan/i }).click();
      await runAxeAuditForScreen(
        page,
        "SCR-09 /analisis (Remedial KKTP)",
        failures,
        auditedScreens,
        /KKTP/i
      );

      // SCR-10: /nilai & /nilai/presensi
      await page.goto("/nilai");
      await runAxeAuditForScreen(page, "SCR-10 /nilai", failures, auditedScreens, /Sumatif IPA/i);

      await page.goto("/nilai/presensi");
      await runAxeAuditForScreen(
        page,
        "SCR-10 /nilai/presensi",
        failures,
        auditedScreens,
        /Riwayat Pertemuan \(1\)/i
      );

      // SCR-11: /permainan & /permainan/[id] (seeded game session)
      await page.goto("/permainan");
      await runAxeAuditForScreen(
        page,
        "SCR-11 /permainan",
        failures,
        auditedScreens,
        /Permainan Kelas Interaktif/i
      );

      await page.goto(`/permainan/${fixtures.gameSessionId}`);
      await runAxeAuditForScreen(
        page,
        "SCR-11 /permainan/[id]",
        failures,
        auditedScreens,
        fixtures.gameRoomCode
      );
    }

    // =========================================================================
    // 3. Mobile Student Screens (SCR-12, SCR-13A, SCR-13B, SCR-13C) + Touch Targets
    // =========================================================================
    const mobileContext: BrowserContext = isDesktopProject
      ? await browser.newContext({ viewport: { width: 375, height: 812 } })
      : page.context();

    try {
      const studentPage = isDesktopProject ? await mobileContext.newPage() : page;

      // SCR-12: /masuk-ujian (lookup form -> student picker -> preparation screen)
      await studentPage.goto("/masuk-ujian");
      await runAxeAuditForScreen(
        studentPage,
        "SCR-12 /masuk-ujian (Lookup Form)",
        failures,
        auditedScreens,
        /Masuk Ruang Ujian/i
      );
      await checkMobileTouchTargets(studentPage, "SCR-12 /masuk-ujian (Lookup Form)", failures);

      await studentPage.getByTestId("input-session-code").fill(fixtures.openExamSessionCode);
      await studentPage.getByTestId("input-pin").fill(fixtures.openExamPin);
      await studentPage.getByTestId("input-active-token").fill(fixtures.openExamToken);
      await studentPage.getByTestId("btn-lookup-session").click();

      const studentOpt = studentPage.locator(
        `[data-testid="student-option"][data-student-id="${fixtures.student1Id}"]`
      );
      await expect(studentOpt).toBeVisible();
      await runAxeAuditForScreen(
        studentPage,
        "SCR-12 /masuk-ujian (Student Picker)",
        failures,
        auditedScreens,
        fixtures.student1Name
      );
      await checkMobileTouchTargets(studentPage, "SCR-12 /masuk-ujian (Student Picker)", failures);

      await studentOpt.click();
      await expect(studentPage.getByTestId("btn-start-exam")).toBeVisible();
      await runAxeAuditForScreen(
        studentPage,
        "SCR-12 /masuk-ujian (Preparation Screen)",
        failures,
        auditedScreens,
        /Persiapan Sebelum Mulai/i
      );
      await checkMobileTouchTargets(
        studentPage,
        "SCR-12 /masuk-ujian (Preparation Screen)",
        failures
      );

      // SCR-13A: /ruang-ujian (active exam)
      await studentPage.getByTestId("btn-start-exam").click();
      await studentPage.waitForURL("**/ruang-ujian");
      await expect(studentPage.getByTestId("question-stem-card")).toBeVisible();
      await runAxeAuditForScreen(
        studentPage,
        "SCR-13A /ruang-ujian (Active Exam)",
        failures,
        auditedScreens,
        /Soal 1 \/ 2/i
      );
      await checkMobileTouchTargets(studentPage, "SCR-13A /ruang-ujian (Active Exam)", failures);
      await verifyFocusVisibleOnTab(studentPage, "SCR-13A /ruang-ujian", 5, failures);

      // SCR-13B: /ruang-ujian (3-strike locked overlay)
      for (let strike = 1; strike <= 3; strike += 1) {
        if (strike > 1) {
          await studentPage.waitForTimeout(1650);
        }
        await triggerHiddenVisibilityStrike(studentPage);
        if (strike < 3) {
          const warnModal = studentPage.getByTestId("strike-warning-modal");
          await expect(warnModal).toBeVisible();
          await studentPage.getByTestId("btn-dismiss-strike-warning").click();
          await expect(warnModal).toBeHidden();
        }
      }
      const lockOverlay = studentPage.getByTestId("strike-lock-overlay");
      await expect(lockOverlay).toBeVisible();
      await expect(lockOverlay.locator("button, a, [role='button']")).toHaveCount(0);
      await runAxeAuditForScreen(
        studentPage,
        "SCR-13B /ruang-ujian (3-Strike Lock Overlay)",
        failures,
        auditedScreens,
        /Ujian Dikunci Sementara/i
      );

      // SCR-13C: /main (student game join + active controller)
      await studentPage.goto(`/main?code=${encodeURIComponent(fixtures.gameRoomCode)}`);
      await expect(studentPage.locator("#student-display-name")).toBeVisible();
      await runAxeAuditForScreen(
        studentPage,
        "SCR-13C /main (Join Screen)",
        failures,
        auditedScreens,
        /Masuk Permainan Kelas/i
      );
      await checkMobileTouchTargets(studentPage, "SCR-13C /main (Join Screen)", failures);

      await studentPage.locator("#student-display-name").fill("Peserta Audit WCAG");
      await studentPage.getByRole("button", { name: "Gabung Permainan" }).click();
      await expect(studentPage.getByTestId("game-option-A")).toBeVisible();
      await runAxeAuditForScreen(
        studentPage,
        "SCR-13C /main (Active Controller)",
        failures,
        auditedScreens,
        /Gas utama yang dilepaskan/i
      );
      await checkMobileTouchTargets(studentPage, "SCR-13C /main (Active Controller)", failures);
    } finally {
      if (isDesktopProject) {
        await mobileContext.close();
      }
    }

    // =========================================================================
    // 4. Mobile Staff Workspace Responsiveness (375x812) — Drawer, Toggle, Cards, Grids
    // =========================================================================
    if (!isDesktopProject) {
      await page.goto("/masuk");
      await waitForPageReady(page, /Masuk ke Ruang Kerja/i);
      await page.locator("#signin-email").fill(fixtures.adminEmail);
      await page.locator("#signin-password").fill(fixtures.adminPassword);
      await page.getByRole("button", { name: /Masuk ke Ruang Kerja/i }).click();
      await page.waitForURL("**/beranda");
      await waitForPageReady(page, /Beranda/i);
      await assertNoHorizontalOverflow(page, "SCR-02 /beranda [mobile]", failures);

      // TopWorkspaceNav mobile drawer (#staff-mobile-drawer)
      const staffDrawerToggle = page.locator('header button[aria-controls="staff-mobile-drawer"]');
      await expect(staffDrawerToggle).toBeVisible();
      await expect(staffDrawerToggle).toHaveAttribute("aria-expanded", "false");
      await assertMinTouchTarget(staffDrawerToggle, "TopWorkspaceNav drawer toggle", failures);

      const staffDrawer = page.locator("#staff-mobile-drawer");
      await expect(staffDrawer).toBeHidden();

      await staffDrawerToggle.click();
      await expect(staffDrawerToggle).toHaveAttribute("aria-expanded", "true");
      await expect(staffDrawer).toBeVisible();
      await assertNoHorizontalOverflow(
        page,
        "SCR-02 /beranda (Staff Drawer Open) [mobile]",
        failures
      );

      for (const pillarRegex of [
        /Kurikulum & Dokumen/i,
        /Bank Soal & Ujian/i,
        /Analisis & Nilai/i,
        /Permainan Kelas/i,
      ]) {
        const pillarLink = staffDrawer.getByRole("link", { name: pillarRegex });
        await expect(pillarLink).toBeVisible();
        await assertMinTouchTarget(
          pillarLink,
          `#staff-mobile-drawer link ${pillarRegex.source}`,
          failures
        );
      }

      // Close drawer cleanly, then reopen to switch role to Guru (TEACHER)
      await staffDrawerToggle.click();
      await expect(staffDrawer).toBeHidden();
      await expect(staffDrawerToggle).toHaveAttribute("aria-expanded", "false");

      await staffDrawerToggle.click();
      await expect(staffDrawer).toBeVisible();
      const guruRoleBtn = staffDrawer.getByRole("button", { name: /Guru/i }).first();
      await assertMinTouchTarget(guruRoleBtn, "#staff-mobile-drawer Guru role button", failures);
      const switchRolePromise = page.waitForResponse(
        (res) => res.url().includes("/api/v1/auth/switch-role") && res.request().method() === "POST"
      );
      await guruRoleBtn.click();
      const switchRoleRes = await switchRolePromise;
      expect(switchRoleRes.ok()).toBe(true);

      // SCR-04: /kurikulum/dokumen mobile panel toggle ("Form Pengaturan" <-> "Editor Dokumen")
      await page.goto(`/kurikulum/dokumen?docId=${fixtures.curriculumDocId}`);
      await waitForPageReady(page, /RPM Fotosintesis WCAG/i);
      await assertNoHorizontalOverflow(page, "SCR-04 /kurikulum/dokumen [mobile]", failures);

      const formToggleBtn = page
        .getByRole("button", { name: /Form Pengaturan/i })
        .or(page.getByRole("tab", { name: /Form Pengaturan/i }))
        .first();
      const editorToggleBtn = page
        .getByRole("button", { name: /Editor Dokumen/i })
        .or(page.getByRole("tab", { name: /Editor Dokumen/i }))
        .first();
      await assertMinTouchTarget(formToggleBtn, "SCR-04 Form Pengaturan toggle [mobile]", failures);
      await assertMinTouchTarget(
        editorToggleBtn,
        "SCR-04 Editor Dokumen toggle [mobile]",
        failures
      );

      const leftFormHeading = page.getByRole("heading", {
        name: /Parameter Kurikulum 13\/2025/i,
      });
      const rightEditorSection = page.locator(
        'section[aria-label="Editor Dokumen Kurikulum Terstruktur"]'
      );

      await formToggleBtn.click();
      await expect(leftFormHeading).toBeVisible();
      await expect(rightEditorSection).toBeHidden();

      await editorToggleBtn.click();
      await expect(rightEditorSection).toBeVisible();
      await expect(leftFormHeading).toBeHidden();
      await assertNoHorizontalOverflow(
        page,
        "SCR-04 /kurikulum/dokumen (Editor) [mobile]",
        failures
      );

      // SCR-06: /bank-soal stacked cards (<md) + >=44px touch buttons + zero overflow
      await page.goto("/bank-soal");
      await waitForPageReady(page, /Bank Soal WCAG/i);
      await expect(page.getByText(/Gas utama yang dilepaskan/i).first()).toBeVisible();
      await assertNoHorizontalOverflow(page, "SCR-06 /bank-soal [mobile]", failures);
      await expect(page.locator("table")).toBeHidden();

      const bankCardButtons = page.locator("main .md\\:hidden button:visible");
      const bankCardBtnCount = await bankCardButtons.count();
      expect(
        bankCardBtnCount,
        "Expected visible mobile stacked card action buttons on /bank-soal"
      ).toBeGreaterThan(0);
      for (let i = 0; i < Math.min(bankCardBtnCount, 4); i += 1) {
        await assertMinTouchTarget(
          bankCardButtons.nth(i),
          `SCR-06 /bank-soal mobile card button #${i + 1}`,
          failures
        );
      }

      // SCR-09: /analisis zero horizontal overflow + >=44px tab targets
      await page.goto(`/analisis?sessionId=${fixtures.closedExamSessionId}`);
      await waitForPageReady(page, /Ujian Selesai CTT/i);
      await assertNoHorizontalOverflow(page, "SCR-09 /analisis (Rekap) [mobile]", failures);

      const cttTab = page.getByRole("tab", { name: /Analisis Butir Soal/i });
      await assertMinTouchTarget(cttTab, "SCR-09 Analisis Butir Soal tab [mobile]", failures);
      await cttTab.click();
      await waitForPageReady(page, /Pakai Lagi|Perbaiki|Ganti/i);
      await assertNoHorizontalOverflow(
        page,
        "SCR-09 /analisis (Analisis Butir Soal) [mobile]",
        failures
      );

      // SCR-10: /nilai & /nilai/presensi sticky matrix + >=44px mobile controls + zero overflow
      await page.goto("/nilai");
      await waitForPageReady(page, /Sumatif IPA/i);
      await assertNoHorizontalOverflow(page, "SCR-10 /nilai [mobile]", failures);

      const editColBtn = page.getByRole("button", { name: /^Edit kolom /i }).first();
      const deleteColBtn = page.getByRole("button", { name: /^Hapus kolom /i }).first();
      await assertMinTouchTarget(editColBtn, "SCR-10 /nilai Edit kolom button [mobile]", failures);
      await assertMinTouchTarget(
        deleteColBtn,
        "SCR-10 /nilai Hapus kolom button [mobile]",
        failures
      );

      await page.goto("/nilai/presensi");
      await waitForPageReady(page, /Riwayat Pertemuan \(1\)/i);
      await assertNoHorizontalOverflow(page, "SCR-10 /nilai/presensi [mobile]", failures);

      const attendanceGroup = page.getByRole("group", { name: /Status kehadiran/i }).first();
      const attendancePill = attendanceGroup.getByRole("button").first();
      await assertMinTouchTarget(
        attendancePill,
        "SCR-10 /nilai/presensi H/S/I/A pill [mobile]",
        failures
      );
    }

    if (isDesktopProject) {
      // Desktop should have audited every screen group across Light + Dark modes (>= 40 mode-screen checks)
      expect(auditedScreens.size).toBeGreaterThanOrEqual(40);
    } else {
      expect(auditedScreens.size).toBeGreaterThanOrEqual(18);
    }

    expect(
      failures,
      `WCAG / Keyboard / Touch Target defects found (${failures.length}):\n\n${failures.join("\n\n")}`
    ).toEqual([]);
  });
});
