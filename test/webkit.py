"""Draws the app in WebKit, Safari's engine, and presses its way through it. Started by shots.node.ts, whose Pi it opens."""

import json
import sys

from playwright.sync_api import sync_playwright

origin, signed_in, shots, collection = sys.argv[1:5]
with sync_playwright() as play:
    browser = play.webkit.launch()
    for width, height in ((402, 874), (1440, 900)):
        for scheme in ("light", "dark"):
            phone = width < 768
            context = browser.new_context(
                viewport={"width": width, "height": height},
                device_scale_factor=2,
                color_scheme=scheme,
                has_touch=phone,
                is_mobile=phone,
            )
            context.add_init_script(
                f"for (const [key, value] of Object.entries({signed_in})) localStorage.setItem(key, value)"
            )
            page = context.new_page()
            said = []
            page.on("pageerror", lambda error, said=said: said.append(str(error)))
            page.on("console", lambda line, said=said: line.type == "error" and said.append(line.text))
            press = lambda what: what.tap() if phone else what.click()
            end = f"{'' if scheme == 'light' else '-dark'}-webkit-{width}.png"

            def draw(name):
                page.wait_for_timeout(2_500)
                before = len(said)
                page.screenshot(path=f"{shots}/{name}{end}")
                # Playwright's own style for a picture, which the page's rules refuse: no fault of the page.
                del said[before:]
                wide = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                if wide > 0:
                    print(name, width, scheme, "is wider than the page by", wide)

            page.goto(f"{origin}/?app=khosla.remix.app")
            page.get_by_role("heading", name="By kind").wait_for()
            draw("start")
            press(page.get_by_role("button", name=collection, exact=True))
            page.get_by_role("heading", name=collection, level=1).wait_for()
            draw("collection")
            press(page.get_by_role("button", name="Back", exact=True))
            page.get_by_role("heading", name="By kind").wait_for()
            press(page.locator("[data-plugin] h3 button").first)
            page.locator('[data-get="ready"], [data-get="stopped"]').wait_for()
            draw("plugin")
            page.go_back()
            page.locator("[data-get]").wait_for(state="detached")
            field = page.get_by_role("searchbox")
            press(field)
            field.fill("stop agents from deleting files")
            field.press("Enter")
            page.get_by_role("heading", name="These look closest").wait_for()
            draw("search")
            field.fill("")
            press(page.get_by_role("button", name="Themes & interface"))
            page.get_by_role("button", name="Show more").wait_for()
            before = page.locator("[data-plugin]").count()
            press(page.get_by_role("button", name="Show more"))
            page.wait_for_function("(count) => document.querySelectorAll('[data-plugin]').length > count", arg=before)
            print("webkit", json.dumps({"width": width, "scheme": scheme, "errors": said}))
            context.close()
    browser.close()
