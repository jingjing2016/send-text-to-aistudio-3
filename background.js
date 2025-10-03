// background.js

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

// --- Offscreen Document Management ---
let creating; // A global promise to avoid race conditions when creating the offscreen document

async function setupOffscreenDocument(path) {
    const offscreenUrl = chrome.runtime.getURL(path);
    // Check if an offscreen document is already running.
    const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl]
    });

    if (existingContexts.length > 0) {
        return;
    }

    // Create the offscreen document.
    if (creating) {
        await creating;
    } else {
        creating = chrome.offscreen.createDocument({
            url: path,
            reasons: ['CLIPBOARD'],
            justification: 'Reading from clipboard requires an offscreen document.',
        });
        await creating;
        creating = null;
    }
}

async function readFromClipboard() {
    await setupOffscreenDocument('offscreen.html');

    // Use a promise to handle the asynchronous response
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
            action: 'read-from-clipboard'
        }, (response) => {
            if (chrome.runtime.lastError) {
                // If an error occurs (e.g., no listener), reject the promise
                return reject(new Error(chrome.runtime.lastError.message));
            }

            if (response && response.success) {
                resolve(response.text);
            } else {
                // Handle cases where the message was received but failed
                reject(new Error(response ? response.error : 'Unknown error reading clipboard.'));
            }
        });
    });
}


// --- Command Listener for Hotkey ---
chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'send-clipboard-in-background') {
        try {
            const clipboardText = await readFromClipboard();
            if (clipboardText) {
                sendTextToTab(clipboardText, false); // Always send in background
            }
        } catch (error) {
            console.error('Failed to read from clipboard:', error);
            chrome.notifications.create({
                type: 'basic',
                iconUrl: 'icon.png',
                title: 'Clipboard Read Failed',
                message: `Could not read from the clipboard: ${error.message}`
            });
        }
    }
});

// --- Message Listener for Icon Clicks ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    // Exclude messages intended for the offscreen document
    if (request.action === 'read-from-clipboard') {
        return; // Let the offscreen document's listener handle this
    }

    if (request.action === "sendText" && request.text) {
        sendTextToTab(request.text, request.sendInForeground);
    }
    // Indicate that the response will be sent asynchronously
    return true;
});


/**
 * Sends the given text to the configured target tab.
 * @param {string} text - The text to send.
 * @param {boolean} [sendInForeground=false] - Whether to activate the tab after sending.
 */
function sendTextToTab(text, sendInForeground = false) {
    chrome.storage.sync.get(DEFAULTS, (data) => {
        const { settings } = data;
        const targetTabIndex = settings.targetTabIndex - 1;

        chrome.tabs.query({ index: targetTabIndex }, (tabs) => {
            if (tabs.length > 0) {
                const targetTab = tabs[0];
                chrome.scripting.executeScript({
                    target: { tabId: targetTab.id },
                    function: fillInputAndSubmit,
                    args: [text, settings.submitKey]
                }, () => {
                    if (sendInForeground) {
                        chrome.tabs.update(targetTab.id, { active: true });
                        chrome.windows.update(targetTab.windowId, { focused: true });
                    }
                });
            } else {
                console.warn(`Send Text: No tab found at index ${settings.targetTabIndex}.`);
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