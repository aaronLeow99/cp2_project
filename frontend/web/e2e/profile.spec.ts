import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectNoCspViolations, useProductionCsp } from "./production-csp";
import type { Profile } from "../src/lib/api";
import { waitForFiniteAnimations } from "./animations";
import { expectBackCloses, expectQuestion, gotoFromOutside } from "./back";

test.use({ timezoneId: "UTC" });

const initialAvatar = "/media/avatar/00000000-0000-4000-8000-000000000042.webp";
const updatedAvatar = "/media/avatar/00000000-0000-4000-8000-000000000043.webp";
const banner = "/media/banner/00000000-0000-4000-8000-000000000044.webp";
const updatedBanner = "/media/banner/00000000-0000-4000-8000-000000000045.webp";
const now = new Date("2026-12-20T16:15:00Z");
const names = {
  "zh-CN": {
    groups: "小组",
    history: "历史",
    stats: "统计",
    attendanceRate: "出席率",
    insufficient: "记录不足",
    edit: "编辑资料",
    banner: "横幅",
    avatar: "头像",
    name: "昵称",
    bio: "简介",
    location: "所在地区（可不填）",
    noLocation: "不填写",
    preview: "预览",
    saveDetails: "保存资料",
    detailsSaved: "资料已保存。",
    chooseBanner: "选择横幅",
    uploadBanner: "上传横幅",
    choose: "选择头像",
    zoom: "缩放",
    crop: "用方向键裁剪头像",
    upload: "上传头像",
    saved: "图片已保存。",
    unsupported: "请选择可读取的 JPEG、PNG 或 WebP 图片。",
    close: "关闭",
    privacy: "隐私与安全",
    everyone: "所有人",
    member: "同活动成员",
    private: "仅自己",
    settingsSaved: "资料可见性已保存。",
    missing: "找不到用户",
    daily: "查看每日出席次数",
    sports: "体育运动",
  },
  ms: {
    groups: "Kumpulan",
    history: "Sejarah",
    stats: "Statistik",
    attendanceRate: "Kadar kehadiran",
    insufficient: "Rekod tidak mencukupi",
    edit: "Edit profil",
    banner: "Sepanduk",
    avatar: "Avatar",
    name: "Nama paparan",
    bio: "Bio",
    location: "Lokasi (pilihan)",
    noLocation: "Tiada lokasi",
    preview: "Pratonton",
    saveDetails: "Simpan butiran",
    detailsSaved: "Butiran profil disimpan.",
    chooseBanner: "Pilih sepanduk",
    uploadBanner: "Muat naik sepanduk",
    choose: "Pilih avatar",
    zoom: "Zum",
    crop: "Pangkas avatar dengan kekunci anak panah",
    upload: "Muat naik avatar",
    saved: "Imej disimpan.",
    unsupported: "Pilih imej JPEG, PNG atau WebP yang boleh dibaca.",
    close: "Tutup",
    privacy: "Privasi dan keselamatan",
    everyone: "Semua orang",
    member: "Ahli aktiviti bersama",
    private: "Anda sahaja",
    settingsSaved: "Keterlihatan profil disimpan.",
    missing: "Pengguna tidak ditemui",
    daily: "Lihat kiraan harian",
    sports: "Sukan",
  },
} as const;
type Locale = keyof typeof names;
const region = (id: string, level: string, name: string, parent_id: string | null) => ({
  id,
  level,
  name,
  code: id,
  parent_id,
  sort_order: 1,
});
const regions = [
  region("my", "country", "Malaysia", null),
  region("sgr", "state", "Selangor", "my"),
  region("pj", "area", "Petaling Jaya", "sgr"),
  region("shah-alam", "area", "Shah Alam", "sgr"),
];
type Viewer = "self" | "member" | "other";
type Visibility = "everyone" | "members" | "private";

async function courtPhoto(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas fixture is unavailable");
    const court = ctx.createLinearGradient(0, 0, 960, 540);
    court.addColorStop(0, "#263b37");
    court.addColorStop(1, "#748078");
    ctx.fillStyle = court;
    ctx.fillRect(0, 0, 960, 540);
    ctx.strokeStyle = "#e3e2d7";
    ctx.lineWidth = 4;
    ctx.translate(480, 270);
    ctx.rotate(-0.22);
    ctx.strokeRect(-333, -175, 666, 350);
    for (const x of [-222, 0, 222]) {
      ctx.beginPath();
      ctx.moveTo(x, -175);
      ctx.lineTo(x, 175);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-333, 0);
    ctx.lineTo(333, 0);
    ctx.stroke();
    return canvas.toDataURL("image/webp").split(",")[1];
  });
  return Buffer.from(base64, "base64");
}

async function setupProfile(page: Page, locale: Locale | "en", theme: string) {
  const photo = await courtPhoto(page);
  let viewer: Viewer = "self";
  let visibility: Visibility = "everyone";
  let avatar = initialAvatar;
  let currentBanner: string | null = banner;
  let hasAttendanceRate = true;
  let uploads = 0;
  let displayName = "Amira Tan";
  let bio = "A regular on the doubles court.";
  let locationId: string | null = "pj";
  const writtenSettings: unknown[] = [];
  const personalReads: Viewer[] = [];
  const history = {
    items: [
      {
        activity_id: "past-doubles",
        title: "Sunday doubles",
        public_slug: "past-doubles",
        category_id: "sports",
        area_name: "Petaling Jaya",
        starts_at: "2026-12-20T16:00:00Z",
        ends_at: "2026-12-20T16:10:00Z",
        status: "completed",
      },
    ],
    next_cursor: null,
  };
  const categories = [
    { id: "sports", code: "sports", name: "Sports" },
    { id: "fitness-wellness", code: "fitness-wellness", name: "Fitness & Wellness" },
    { id: "board", code: "tabletop-games", name: "Tabletop Games" },
  ];
  function current(): Profile {
    return {
      id: viewer,
      username: viewer === "self" ? "amira" : viewer === "member" ? "lina" : "izwan",
      email: `${viewer}@example.com`,
      email_verified: true,
      display_name: viewer === "self" ? displayName : viewer === "member" ? "Lina Ng" : "Izwan Lim",
      bio: viewer === "self" ? bio : null,
      interests: [],
      consents: [],
      home_area_id: null,
      profile_location_id: viewer === "self" ? locationId : null,
      home_point: null,
    };
  }
  await page.clock.setFixedTime(now);
  await useProductionCsp(page);
  await page.addInitScript(
    ({ locale, theme }) => {
      localStorage.setItem("gatherx.display", JSON.stringify({ locale, theme }));
    },
    { locale, theme },
  );
  await page.route("**/media/**", (route) =>
    route.fulfill({ contentType: "image/webp", body: photo }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.replace("/api/v1/", "");
    const reply = (json: unknown) => route.fulfill({ json });
    const notFound = () =>
      route.fulfill({
        status: 404,
        json: { error: { code: "PROFILE_NOT_FOUND", message: "Profile not found" } },
      });
    switch (endpoint) {
      case "users/me":
        if (request.method() === "PATCH") {
          expect(request.headers()["x-csrf-token"]).toBe("e2e");
          const patch = request.postDataJSON() as {
            display_name: string;
            bio: string;
            profile_location_id?: string | null;
          };
          displayName = patch.display_name;
          bio = patch.bio;
          if (patch.profile_location_id !== undefined) locationId = patch.profile_location_id;
        }
        return reply(current());
      case "auth/csrf":
        return route.fulfill({
          status: 204,
          headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
        });
      case "users/me/settings":
        if (request.method() === "PATCH") {
          const patch = request.postDataJSON() as { profile_visibility: Visibility };
          writtenSettings.push(patch);
          visibility = patch.profile_visibility;
        }
        return reply({ locale, theme, profile_visibility: visibility, email_notifications: true });
      case "users/me/banner":
        expect(request.headers()["x-csrf-token"]).toBe("e2e");
        if (request.method() === "DELETE") {
          currentBanner = null;
          return route.fulfill({ status: 204 });
        }
        expect(request.headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
        expect(request.postDataBuffer()?.includes("WEBP")).toBe(true);
        currentBanner = updatedBanner;
        return reply({ url: currentBanner });
      case "users/me/avatar":
        expect(request.headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
        expect(request.headers()["x-csrf-token"]).toBe("e2e");
        expect(request.postDataBuffer()?.includes("WEBP")).toBe(true);
        uploads++;
        if (uploads === 1)
          return route.fulfill({ status: 415, json: { error: { code: "UNSUPPORTED_IMAGE" } } });
        avatar = updatedAvatar;
        return reply({ url: avatar });
      case "users/me/category-prefs":
        return reply({ category_ids: [], is_default: true });
      case "categories":
        return reply({ items: categories });
      case "regions":
        return reply({ items: regions });
      case "notifications":
        return reply({ unread_count: 0, next_cursor: null, items: [] });
      case "users/me/rsvps":
        // The shell reads upcoming RSVPs for its offer popup on all signed-in routes.
        if (url.searchParams.get("upcoming") === "true")
          return reply({ items: [], next_cursor: null });
        personalReads.push(viewer);
        return reply({
          next_cursor: null,
          items: [
            {
              activity_id: "joined-doubles",
              activity_starts_at: "2026-12-21T09:00:00Z",
              status: "confirmed",
            },
            {
              activity_id: "future-doubles",
              activity_starts_at: "2026-12-23T10:00:00Z",
              status: "confirmed",
            },
            {
              activity_id: "waiting",
              activity_starts_at: "2026-12-22T09:00:00Z",
              status: "waitlisted",
            },
          ],
        });
      case "activities/joined-doubles":
        return reply({
          id: "joined-doubles",
          public_slug: "joined-doubles",
          status: "published",
          title: "Monday doubles",
          starts_at: "2026-12-21T09:00:00Z",
          ends_at: "2026-12-21T11:00:00Z",
          viewer: { rsvp: { status: "confirmed" } },
        });
      case "activities":
        personalReads.push(viewer);
        return reply({
          next_cursor: null,
          items: [
            {
              id: "future-doubles",
              public_slug: "future-doubles",
              status: "published",
              title: "Evening doubles",
              starts_at: "2026-12-23T10:00:00Z",
              ends_at: "2026-12-23T12:00:00Z",
            },
          ],
        });
      case "users/amira":
      case "users/amira/history":
      case "users/amira/stats":
        if (
          viewer !== "self" &&
          (visibility === "private" || (visibility === "members" && viewer !== "member"))
        ) {
          return notFound();
        }
        if (endpoint.endsWith("/history")) {
          return reply({
            ...history,
            items: history.items.map((item) => ({
              ...item,
              outcome: viewer === "self" ? "attended" : null,
            })),
          });
        }
        if (endpoint.endsWith("/stats")) {
          return reply({
            heatmap: [{ date: "2026-12-21", count: 2 }],
            categories: [{ category_id: "sports", count: 2 }],
            show_up_rate:
              viewer === "self" && hasAttendanceRate
                ? { rate: 43 / 47, attended: 43, no_show: 4 }
                : null,
          });
        }
        return reply({
          username: "amira",
          display_name: displayName,
          bio,
          avatar_url: avatar,
          banner_url: currentBanner,
          home_area_name: "Kajang",
          location_name: regions.find(({ id }) => id === locationId)?.name ?? null,
          member_since: "2026-02-15T00:00:00Z",
          relation: viewer,
          profile_visibility: viewer === "self" ? visibility : null,
        });
      default:
        return notFound();
    }
  });
  return {
    photo,
    switchTo: (relation: Viewer, setting: Visibility) => {
      viewer = relation;
      visibility = setting;
    },
    clearAttendanceRate: () => {
      hasAttendanceRate = false;
    },
    writtenSettings,
    personalReads,
  };
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.SCREENSHOTS === "1") {
    await page.screenshot({
      path: info.outputPath(`${name}.png`),
      fullPage: true,
      animations: "disabled",
    });
  }
}

for (const locale of ["zh-CN", "ms"] as const) {
  for (const width of [390, 1440]) {
    test(`profile views, settings and lazy crop in ${locale} at ${width}px`, async ({
      page,
    }, info) => {
      test.setTimeout(60_000);
      const copy = names[locale];
      await page.setViewportSize({ width, height: 1020 });
      const assets = new Set<string>();
      page.on("request", (request) => {
        if (request.url().includes("/assets/")) assets.add(request.url());
      });
      const backend = await setupProfile(page, locale, locale === "zh-CN" ? "dark" : "light");
      const take = (name: string) => capture(page, info, `profile-${locale}-${width}-${name}`);
      const rate = page.getByRole("region", { name: copy.attendanceRate });
      await page.goto("/u/amira");
      await expect(page.getByRole("heading", { name: "Amira Tan" })).toBeVisible();
      await expect(page.getByRole("tab", { name: copy.groups })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.getByRole("link", { name: /Evening doubles/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /Monday doubles/ })).toBeVisible();
      expect([...assets].some((path) => path.includes("EditProfileDialog"))).toBe(false);
      await take("self");
      // The charts sit under the header for every viewer; there is no Stats tab (PR 5).
      await expect(page.getByRole("tab", { name: copy.stats })).toHaveCount(0);
      await expect(page.getByText(copy.sports, { exact: true }).last()).toBeVisible();
      await expect(
        rate.getByText(
          new Intl.NumberFormat(locale, {
            style: "percent",
            maximumFractionDigits: 1,
          }).format(43 / 47),
          { exact: true },
        ),
      ).toBeVisible();
      await take("attendance-rate");
      if (width === 390) {
        await page.setViewportSize({ width: 375, height: 1020 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      }
      await waitForFiniteAnimations(page);
      const ownerAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(ownerAxe.violations).toEqual([]);
      if (width === 390) {
        await page.setViewportSize({ width, height: 1020 });
      }
      await page.getByRole("tab", { name: copy.groups }).click();

      await page.getByRole("button", { name: copy.edit }).click();
      const dialog = page.getByRole("dialog", { name: copy.edit });
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe("hidden");

      // D-39 order: banner, avatar, display name, bio, location, then live preview.
      const bannerGroup = dialog.getByRole("group", { name: copy.banner });
      const avatarGroup = dialog.getByRole("group", { name: copy.avatar });
      const nameField = dialog.getByLabel(copy.name);
      const bioField = dialog.getByLabel(copy.bio);
      const locationField = dialog.getByLabel(copy.location);
      const previewRegion = dialog.getByRole("region", { name: copy.preview });
      const positions = await Promise.all(
        [bannerGroup, avatarGroup, nameField, bioField, locationField, previewRegion].map(
          async (item) => (await item.boundingBox())!.y,
        ),
      );
      expect(positions).toEqual([...positions].sort((a, b) => a - b));

      // Upload a banner and verify the live preview shows it.
      const bannerChooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: copy.chooseBanner }).click();
      await (
        await bannerChooser
      ).setFiles({ name: "cover.webp", mimeType: "image/webp", buffer: backend.photo });
      await expect(previewRegion.locator('img[src^="blob:"]')).toBeVisible();
      await dialog.getByRole("button", { name: copy.uploadBanner }).click();
      await expect(previewRegion.locator(`img[src="${updatedBanner}"]`)).toBeVisible();

      await nameField.fill("Amira T.");
      await expect(previewRegion.getByText("Amira T.", { exact: true })).toBeVisible();
      await expect(previewRegion.getByText("Petaling Jaya", { exact: true })).toBeVisible();
      await locationField.selectOption(copy.noLocation);
      await expect(previewRegion.getByText("Petaling Jaya", { exact: true })).toHaveCount(0);
      await locationField.selectOption("Shah Alam");
      await expect(previewRegion.getByText("Shah Alam", { exact: true })).toBeVisible();
      const editorAxe = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(editorAxe.violations).toEqual([]);
      await dialog.getByRole("button", { name: copy.saveDetails }).click();
      await expect(dialog.getByText(copy.detailsSaved)).toBeVisible();
      const chooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: copy.choose }).press("Enter");
      await (
        await chooser
      ).setFiles({ name: "fixture.webp", mimeType: "image/webp", buffer: backend.photo });
      const crop = dialog.getByRole("group", { name: copy.crop });
      await expect(crop).toBeVisible();
      const slider = dialog.getByRole("slider", { name: copy.zoom });
      await slider.press("ArrowRight");
      await expect(slider).not.toHaveValue("1");
      const croppedImage = dialog.locator("img.reactEasyCrop_Image");
      const transform = () =>
        croppedImage.evaluate((image) => (image as HTMLImageElement).style.transform);
      const beforeKeyboard = await transform();
      await crop.press("ArrowRight");
      await expect.poll(transform).not.toBe(beforeKeyboard);
      if (width === 390) {
        const touch = await page.context().newCDPSession(page);
        const box = await crop.boundingBox();
        if (!box) throw new Error("Crop area is missing");
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const beforeTouch = await transform();
        await touch.send("Emulation.setTouchEmulationEnabled", {
          enabled: true,
          maxTouchPoints: 1,
        });
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + 24, y }],
        });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await touch.detach();
        await expect.poll(transform).not.toBe(beforeTouch);
      }
      expect([...assets].some((path) => /EditProfileDialog-.*\.js$/.test(path))).toBe(true);
      await expect(page.locator('link[rel="stylesheet"][href*="ImageCropper-"]')).toBeAttached();
      await take("edit-crop");
      await dialog.getByRole("button", { name: copy.upload }).click();
      await expect(dialog.getByRole("alert")).toHaveText(copy.unsupported);
      await expect(dialog.getByLabel(copy.name)).toHaveValue("Amira T.");
      await dialog.getByRole("button", { name: copy.upload }).click();
      await expect(avatarGroup.getByText(copy.saved)).toBeVisible();
      await expect(avatarGroup.locator(`img[src="${updatedAvatar}"]`)).toBeVisible();
      await expect(previewRegion.locator(`img[src="${updatedAvatar}"]`)).toBeVisible();
      await expectNoCspViolations(page);
      await dialog.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Amira T." })).toBeVisible();
      await expect(page.getByText("Shah Alam", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: copy.edit })).toBeFocused();

      await page.goto("/settings/privacy");
      await expect(page.getByRole("heading", { name: copy.privacy })).toBeVisible();
      await expect(page.getByRole("radio", { name: copy.everyone })).toBeChecked();
      await page.getByRole("radio", { name: copy.member }).click();
      await expect(page.getByText(copy.settingsSaved)).toBeVisible();
      await expect(page.getByRole("radio", { name: copy.member })).toBeChecked();
      expect(backend.writtenSettings).toEqual([{ profile_visibility: "members" }]);
      await expect(page.getByRole("radio", { name: copy.private })).not.toBeChecked();
      await take("visibility");
      await waitForFiniteAnimations(page);
      const optionsAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(optionsAxe.violations).toEqual([]);

      for (const viewer of ["member", "other"] as const) {
        backend.switchTo(viewer, viewer === "member" ? "members" : "everyone");
        await page.goto("/u/amira");
        await expect(page.getByRole("tab", { name: copy.history })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(page.getByRole("tab", { name: copy.groups })).toHaveCount(0);
        await expect(page.getByRole("button", { name: copy.edit })).toHaveCount(0);
        await expect(page.getByRole("link", { name: /Sunday doubles/ })).toBeVisible();
        const name = viewer === "member" ? "member" : "stranger";
        await take(`${name}-history`);
        await expect(page.getByRole("tab", { name: copy.stats })).toHaveCount(0);
        await expect(page.locator("main dl").getByText(copy.sports, { exact: true })).toBeVisible();
        await expect(rate).toHaveCount(0);
        await take(`${name}-stats`);
        await page.getByText(copy.daily, { exact: true }).press("Enter");
        const table = page.getByRole("table");
        const malaysiaToday = table.getByRole("row").filter({
          has: page.locator('time[datetime="2026-12-21"]'),
        });
        await expect(malaysiaToday.getByRole("cell", { name: "2", exact: true })).toBeVisible();
        await expect(table.getByRole("cell", { name: "0", exact: true }).first()).toBeVisible();
        expect(await table.ariaSnapshot()).toContain('cell "2"');
        const radar = await page.locator("main dl").ariaSnapshot();
        expect(radar).toContain(copy.sports);
        expect(radar).toMatch(/definition.*2/);
        await waitForFiniteAnimations(page);
        const chartAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        expect(chartAxe.violations).toEqual([]);
      }
      expect(backend.personalReads).not.toContain("member");
      expect(backend.personalReads).not.toContain("other");

      backend.switchTo("other", "private");
      await page.goto("/u/amira");
      await expect(page.getByRole("heading", { name: copy.missing })).toBeVisible();
      const privateView = await page.getByRole("main").innerText();
      await take("private-404");
      await page.goto("/u/unknown");
      await expect(page.getByRole("heading", { name: copy.missing })).toBeVisible();
      expect(await page.getByRole("main").innerText()).toBe(privateView);

      backend.switchTo("self", "everyone");
      backend.clearAttendanceRate();
      await page.goto("/u/amira?tab=stats");
      await expect(rate.getByText(copy.insufficient, { exact: true })).toBeVisible();
      await take("attendance-insufficient");
      await expectNoCspViolations(page);
    });
  }
}

test("Back closes Edit profile, and asks before unsaved changes are lost", async ({ page }) => {
  await setupProfile(page, "en", "light");
  await gotoFromOutside(page, "/u/amira");
  const dialog = page.getByRole("dialog", { name: "Edit profile" });
  const open = () => page.getByRole("button", { name: "Edit profile" }).click();
  await expectBackCloses(page, { dialog, open, param: "edit=1" });

  await gotoFromOutside(page, "/u/amira");
  const name = dialog.getByLabel("Display name");
  await expectQuestion(page, {
    dialog,
    open,
    change: () => name.fill("Amira T."),
    kept: async () => {
      await expect(name).toHaveValue("Amira T.");
      expect(await page.evaluate(() => Reflect.get(window, "gatherxCspViolations"))).toEqual([]);
    },
  });
});

test("Edit profile opened by a link closes to the profile", async ({ page }) => {
  await setupProfile(page, "en", "light");
  await gotoFromOutside(page, "/u/amira?edit=1");
  const dialog = page.getByRole("dialog", { name: "Edit profile" });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL("/u/amira");
  await page.goBack();
  await expect(page).toHaveURL("/before-the-app");
});
