// background.js

// --- 1. Create Context Menu on Install ---
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: "set-target-icon",
        title: "Set as target click icon",
        contexts: ["image"]
    });
});

// --- 2. Listen for Context Menu Clicks ---
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "set-target-icon" && info.srcUrl) {
        // Save the clicked image's URL to storage
        chrome.storage.sync.set({ targetIconUrl: info.srcUrl }, () => {
            // Notify the user that the target has been set
            chrome.notifications.create({
                type: 'basic',
                iconUrl: 'icon.png',
                title: 'Target Set',
                message: `The icon has been set. Use Ctrl+Shift+F to click it.`
            });
        });
    }
});

const DEFAULTS = {
    settings: {
        targetTabIndex: 1,
        submitKey: 'ctrl-enter',
        position: {
            anchor: 'top-right',
            offsetX: 0,
            offsetY: 0
        }
    }
};

// Listen for messages from the content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "sendText" && request.text) {
        // First, get the user's settings from storage
        chrome.storage.sync.get(DEFAULTS, (data) => {
            const { settings } = data;
            // The user provides a 1-based index, but the API expects 0-based.
            const targetTabIndex = settings.targetTabIndex - 1;

            // 1. Find the target tab by its index
            chrome.tabs.query({ index: targetTabIndex }, (tabs) => {
                if (tabs.length > 0) {
                    const targetTab = tabs[0];
                    // 2. Execute script in the found tab
                    chrome.scripting.executeScript({
                        target: { tabId: targetTab.id },
                        function: fillInputAndSubmit,
                        args: [request.text, settings.submitKey] // Pass text and submit key
                    }, () => {
                        // 3. After script execution, check if we need to bring the tab to the foreground
                        if (request.sendInForeground) {
                            chrome.tabs.update(targetTab.id, { active: true });
                            chrome.windows.update(targetTab.windowId, { focused: true });
                        }
                    });
                } else {
                    // 3. If no tab is found, notify the user.
                    // This is better than creating a new tab, which might not be what the user wants.
                    console.warn(`Send Text: No tab found at index ${settings.targetTabIndex}.`);
                    // Optionally, create a user-facing notification
                    chrome.notifications.create({
                        type: 'basic',
                        iconUrl: 'icon.png',
                        title: 'Send Text Failed',
                        message: `Could not find a tab at position ${settings.targetTabIndex}.`
                    });
                }
            });
        });
    }
    // Return true to indicate you wish to send a response asynchronously
    return true;
});

// --- 3. Listen for Keyboard Shortcut ---
chrome.commands.onCommand.addListener((command) => {
    if (command === "click-target-icon") {
        // Get the saved target icon URL from storage
        chrome.storage.sync.get("targetIconUrl", ({ targetIconUrl }) => {
            if (targetIconUrl) {
                // Get the current active tab
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs.length > 0) {
                        // Execute the script in the active tab
                        chrome.scripting.executeScript({
                            target: { tabId: tabs[0].id },
                            function: findAndClickImages,
                            args: [targetIconUrl]
                        });
                    }
                });
            } else {
                // Notify user that no target is set
                chrome.notifications.create({
                    type: 'basic',
                    iconUrl: 'icon.png',
                    title: 'Click Failed',
                    message: `No target icon has been set. Right-click an image and select "Set as target click icon".`
                });
            }
        });
    }
});

/**
 * This function is injected into the target page.
 * It fills an input field and simulates a keypress to submit.
 * @param {string} text - The text to fill.
 * @param {string} submitKey - The key to simulate ('enter' or 'ctrl-enter').
 */
function fillInputAndSubmit(text, submitKey) {
    const inputField = document.querySelector('textarea, [contenteditable="true"]');
    
    if (!inputField) {
        // If no input field is found, try again after a delay.
        setTimeout(() => {
            const fallbackInputField = document.querySelector('textarea, [contenteditable="true"]');
            if (fallbackInputField) {
                fillInputAndSubmit(text, submitKey);
            } else {
                alert("Could not find a suitable input field on the target page.");
            }
        }, 1000);
        return;
    }

    // --- Step 1: Fill the text ---
    if (inputField.isContentEditable) {
        inputField.focus();
        document.execCommand('insertText', false, text);
    } else {
        inputField.value = text;
        inputField.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // --- Step 2: Simulate the keypress after a short delay ---
    // The delay gives frameworks like React time to process the input change
    // and enable/update any relevant UI elements like a submit button.
    setTimeout(() => {
        const useCtrlKey = submitKey === 'ctrl-enter';
        const useAltKey = submitKey === 'alt-enter';
        const commonEventProps = {
            key: 'Enter',
            code: 'Enter',
            ctrlKey: useCtrlKey,
            altKey: useAltKey,
            bubbles: true,
            cancelable: true
        };

        const keydownEvent = new KeyboardEvent('keydown', commonEventProps);
        inputField.dispatchEvent(keydownEvent);

        const keyupEvent = new KeyboardEvent('keyup', commonEventProps);
        inputField.dispatchEvent(keyupEvent);
    }, 100); // 100ms delay
}

/**
 * This function is injected into the active page.
 * It finds all images matching the stored URL and clicks them.
 * @param {string} targetUrl - The URL of the target image to click.
 */
function findAndClickImages(targetUrl) {
    // Find all images on the page
    const images = document.querySelectorAll('img');
    let clickedCount = 0;

    // Iterate over the images and click the ones that match the target URL
    images.forEach(img => {
        if (img.src === targetUrl) {
            img.click();
            clickedCount++;
        }
    });

    // You could add a notification here if you want to confirm the click
    // For example, by sending a message back to the background script.
    if (clickedCount === 0) {
        // Optionally, alert the user if no matching images were found
        alert(`Could not find any images matching the target URL: ${targetUrl}`);
    }
}