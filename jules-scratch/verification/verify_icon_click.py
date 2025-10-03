import asyncio
from playwright.async_api import async_playwright, expect
import os
import time

async def main():
    # The URL of the image we want to set as the target
    target_icon_url = "https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png"

    # Path to the extension and the test page
    extension_path = os.path.abspath('.')
    test_page_path = "file://" + os.path.abspath('jules-scratch/verification/test.html')

    async with async_playwright() as p:
        # Launch a persistent browser context to load the extension
        context = await p.chromium.launch_persistent_context(
            "",
            headless=True,  # Set to True to run without a browser UI
            args=[
                f"--disable-extensions-except={extension_path}",
                f"--load-extension={extension_path}",
            ],
        )

        try:
            # Wait for the service worker to be created, which is more reliable than a fixed sleep
            service_worker = await context.wait_for_event('serviceworker')
        except Exception as e:
            print(f"Error: Could not find the extension's service worker: {e}")
            await context.close()
            return

        print("Service worker found successfully.")

        # --- Simulate setting the target icon URL in storage ---
        # This is a workaround for not being able to right-click the context menu.
        # We wrap the call in a Promise to ensure the script waits for it to complete.
        await service_worker.evaluate(
            f'''() => {{
                return new Promise(resolve => {{
                    chrome.storage.sync.set({{ targetIconUrl: "{target_icon_url}" }}, () => resolve());
                }});
            }}'''
        )
        print("Successfully set the target icon URL in storage.")

        # --- Test the functionality ---
        page = await context.new_page()
        await page.goto(test_page_path)

        # Verify the initial state
        status_element = page.locator("#status")
        await expect(status_element).to_have_text("Status: Icon has not been clicked.")
        print("Initial status verified.")

        # Simulate the keyboard shortcut (Ctrl+Shift+F)
        await page.keyboard.press("Control+Shift+F")
        print("Keyboard shortcut pressed.")

        # Give it a moment for the click to be processed
        await asyncio.sleep(1)

        # Verify that the icon was clicked and the status changed
        await expect(status_element).to_have_text("Status: Icon was clicked successfully!")
        print("Final status verified. The icon was clicked!")

        # Take a screenshot for final verification
        screenshot_path = "jules-scratch/verification/verification.png"
        await page.screenshot(path=screenshot_path)
        print(f"Screenshot saved to {screenshot_path}")

        await context.close()

if __name__ == "__main__":
    asyncio.run(main())