// Email Sender Script for SenseiCRM
// Created by MELARA
// Version: 2.0

(function() {
    "use strict";

    // Check for required objects
    if (!window.vueBee || !window.counterNotification || !window.turnstile) {
        alert("Error: This page doesn't expose vueBee, counterNotification or turnstile. Open this on the CRM page and try again.");
        return;
    }

    // Cloudflare PAT bypass handling
    const CloudflareBypass = {
        isBlocked: false,
        retryCount: 0,
        maxRetries: 3,
        
        // Check if response indicates Cloudflare PAT block
        checkForBlock: function(response) {
            if (!response) return false;
            
            const status = response.status || response.statusCode;
            const headers = response.headers || {};
            const body = response.body || response.data || '';
            
            // Check for Cloudflare PAT indicators
            const isBlocked = (
                status === 401 &&
                headers['www-authenticate'] && 
                headers['www-authenticate'].includes('PrivateToken') &&
                body.toString().includes('challenge-platform')
            );
            
            if (isBlocked) {
                this.isBlocked = true;
                this.retryCount++;
                console.warn("Cloudflare PAT block detected");
            }
            
            return isBlocked;
        },
        
        // Handle the block by waiting and retrying
        handleBlock: async function() {
            if (this.retryCount >= this.maxRetries) {
                throw new Error("Max Cloudflare bypass retries exceeded");
            }
            
            // Wait with exponential backoff
            const delay = Math.min(30000, 1000 * Math.pow(2, this.retryCount));
            console.log(`Waiting ${delay}ms before retry ${this.retryCount + 1}/${this.maxRetries}`);
            
            await new Promise(resolve => setTimeout(resolve, delay));
            
            // Refresh the page to get new tokens
            if (this.retryCount > 1) {
                console.log("Refreshing page to reset Cloudflare challenge");
                window.location.reload();
                return false;
            }
            
            return true;
        },
        
        // Reset the bypass state
        reset: function() {
            this.isBlocked = false;
            this.retryCount = 0;
        }
    };

    // Initialize Pusher for real-time monitoring
    function initializePusher() {
        try {
            const CHANNELS = [
                'admin-RmNwam5iN293WURQaFdweU45WUtvdz09',
                'user-dm1pZlVUb3lwdGczYWJaeWRsL0V5dz09-NHBQV3JKVUlLcjZsQTRkTGNhaDZ2Zz09'
            ];

            // Use existing Pusher if available, otherwise create one
            const pusherInstance = window.Pusher ? new Pusher('ebb32a98d93f79e2bbc6', {
                cluster: 'mt1',
                forceTLS: true,
                disableStats: true
            }) : null;

            if (pusherInstance) {
                console.log('🔌 Pusher instance created for monitoring');

                pusherInstance.connection.bind('connected', () => {
                    console.log('✅ Pusher connected! Socket ID:', pusherInstance.connection.socket_id);
                });

                pusherInstance.connection.bind('error', (err) => {
                    console.error('❌ Pusher error:', err);
                });

                // Subscribe to channels
                CHANNELS.forEach(channelName => {
                    try {
                        const channel = pusherInstance.subscribe(channelName);
                        console.log(`📡 Subscribed to channel: ${channelName}`);

                        // Listen for admin events that might indicate blocks
                        channel.bind('admin-event', (data) => {
                            console.log('👨‍💼 Admin event:', data);
                            if (data.type === 'security_alert' || data.type === 'rate_limit') {
                                CloudflareBypass.isBlocked = true;
                                updateCloudflareStatus();
                            }
                        });
                    } catch (e) {
                        console.error('Failed to subscribe to channel:', channelName, e);
                    }
                });

                return pusherInstance;
            }
        } catch (error) {
            console.error('Failed to initialize Pusher:', error);
        }
        return null;
    }

    // Modified HTTP request function with PAT handling
    const originalRequest = window.vueBee.$http.post;
    
    // Override the request method to handle PAT challenges
    window.vueBee.$http.patProtectedPost = async function(url, data, config = {}) {
        let attempts = 0;
        const maxAttempts = 3;
        
        while (attempts < maxAttempts) {
            attempts++;
            
            try {
                const response = await originalRequest.call(this, url, data, config);
                
                // Check if we got blocked by Cloudflare PAT
                if (CloudflareBypass.checkForBlock(response)) {
                    updateCloudflareStatus();
                    const shouldContinue = await CloudflareBypass.handleBlock();
                    if (!shouldContinue) {
                        throw new Error("Cloudflare PAT block could not be bypassed");
                    }
                    continue; // Retry the request
                }
                
                // Reset bypass state on successful request
                CloudflareBypass.reset();
                updateCloudflareStatus();
                return response;
                
            } catch (error) {
                // Check if error indicates Cloudflare PAT block
                if (error.response && CloudflareBypass.checkForBlock(error.response)) {
                    updateCloudflareStatus();
                    const shouldContinue = await CloudflareBypass.handleBlock();
                    if (!shouldContinue) {
                        throw new Error("Cloudflare PAT block could not be bypassed: " + error.message);
                    }
                    continue; // Retry the request
                }
                
                // For other errors, throw immediately
                throw error;
            }
        }
        
        throw new Error(`Request failed after ${maxAttempts} attempts due to Cloudflare PAT`);
    };

    // Update Cloudflare status display
    function updateCloudflareStatus() {
        const indicator = document.getElementById("cloudflare-status");
        if (indicator) {
            if (CloudflareBypass.isBlocked) {
                indicator.style.display = "block";
                indicator.style.backgroundColor = "#ef4444";
                indicator.textContent = `Cloudflare: Blocked (${CloudflareBypass.retryCount})`;
            } else {
                indicator.style.display = "block";
                indicator.style.backgroundColor = "#10b981";
                indicator.textContent = "Cloudflare: OK";
                
                // Hide after 3 seconds if everything is fine
                setTimeout(() => {
                    if (indicator && !CloudflareBypass.isBlocked) {
                        indicator.style.display = "none";
                    }
                }, 3000);
            }
        }
    }

    // Add Cloudflare status indicator to your UI
    function addCloudflareStatus() {
        // Create a simple status element without using the el function
        const statusIndicator = document.createElement("div");
        statusIndicator.id = "cloudflare-status";
        statusIndicator.style.position = "fixed";
        statusIndicator.style.bottom = "10px";
        statusIndicator.style.right = "10px";
        statusIndicator.style.padding = "8px 12px";
        statusIndicator.style.borderRadius = "4px";
        statusIndicator.style.backgroundColor = "#10b981";
        statusIndicator.style.color = "white";
        statusIndicator.style.fontSize = "12px";
        statusIndicator.style.zIndex = "10000";
        statusIndicator.style.display = "none";
        statusIndicator.textContent = "Cloudflare: OK";
        
        document.body.appendChild(statusIndicator);
        
        // Monitor Cloudflare status
        setInterval(updateCloudflareStatus, 1000);
    }

    // Initialize Pusher and Cloudflare monitoring
    setTimeout(() => {
        initializePusher();
        addCloudflareStatus();
    }, 2000);

    // Utility functions
    const wait = ms => new Promise(r => setTimeout(r, ms));

    const readFileAsText = file => new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = ev => resolve(ev.target.result);
        r.onerror = reject;
        r.readAsText(file);
    });

    const TURNSTILE_SITEKEY = "0x4AAAAAABusJkTsE6W3rLfH";
    const TURNSTILE_SIZE = "flexible";
    const fixedFrom = "sensei@senseicrm.com";

    // Global variables
    let stopRequested = false;
    let progressBar = null;

    // Initialize progress circle
    setTimeout(() => {
        if (typeof ProgressBar !== 'undefined') {
            progressBar = new ProgressBar.Circle('#progressCircle', {
                color: '#06b6d4',
                trailColor: '#0a1c33',
                trailWidth: 8,
                duration: 300,
                strokeWidth: 10,
                text: {
                    value: '0%',
                    style: {
                        color: '#fff',
                        position: 'absolute',
                        top: '50%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        fontSize: '20px',
                        fontWeight: 'bold'
                    }
                }
            });
        }
    }, 1000);

    // --- Turnstile helper ---
    async function getTurnstileTokenOnce() {
        return new Promise((resolve, reject) => {
            try {
                // Update captcha status
                document.getElementById('captcha-status').innerHTML = '<i class="fas fa-spinner fa-spin"></i> Solving CAPTCHA...';
                
                const container = document.createElement("div");
                container.style.display = "inline-block";
                container.style.transform = "scale(0.8)";
                container.style.transformOrigin = "center";
                
                // Create a wrapper for the captcha to center it
                const captchaWrapper = document.createElement("div");
                captchaWrapper.style.display = "flex";
                captchaWrapper.style.justifyContent = "center";
                captchaWrapper.style.alignItems = "center";
                captchaWrapper.style.width = "100%";
                captchaWrapper.style.height = "80px";
                
                captchaWrapper.appendChild(container);
                document.getElementById('captcha-container').appendChild(captchaWrapper);
                
                const wid = turnstile.render(container, {
                    sitekey: TURNSTILE_SITEKEY,
                    size: TURNSTILE_SIZE,
                    theme: "light",
                    callback: token => { 
                        try { turnstile.remove(wid); } catch {}
                        try { container.remove(); } catch {}
                        document.getElementById('captcha-status').innerHTML = '<i class="fas fa-check-circle" style="color: #10b981;"></i> CAPTCHA solved successfully';
                        resolve(token); 
                    },
                    "error-callback": err => { 
                        try { turnstile.remove(wid); } catch {}
                        try { container.remove(); } catch {}
                        document.getElementById('captcha-status').innerHTML = '<i class="fas fa-times-circle" style="color: #ef4444;"></i> CAPTCHA error';
                        reject(new Error("Turnstile error")); 
                    },
                    "expired-callback": () => { 
                        try { turnstile.reset(wid); } catch {} 
                    }
                });
                
                try { 
                    turnstile.execute(wid); 
                } catch { 
                    try { 
                        turnstile.reset(wid); 
                        turnstile.execute(wid); 
                    } catch {} 
                }
                
                setTimeout(() => {
                    try {
                        turnstile.remove(wid);
                        container.remove();
                    } catch (e) {}
                    reject(new Error("Turnstile timeout"));
                }, 60000);
            } catch (err) { 
                document.getElementById('captcha-status').innerHTML = '<i class="fas fa-times-circle" style="color: #ef4444;"></i> CAPTCHA error';
                reject(err); 
            }
        });
    }

    // --- Modified singleSend function with PAT handling ---
    async function singleSend(to, subject, fromName, htmlBody) {
        let attempt = 0;
        const maxAttempts = 6;
        const baseDelay = 1000;
        
        while (attempt < maxAttempts) {
            attempt++;
            try {
                if (stopRequested) return { ok: false, msg: "Stopped by user" };

                // Get captcha token
                const cfToken = await getTurnstileTokenOnce();

                const payloadBase = {
                    template_id: "0",
                    building_pdf_id: null,
                    template: htmlBody,
                    admin_id: 1163,
                    subject: subject,
                    module: "quote",
                    module_id: "MnREdTBpNDhJVkVMRmVKb3JCMHQ5UT09",
                    mail_for_manager: false,
                    email_type: "",
                    order_building_id: null,
                    bcc: "",
                    from: fixedFrom,
                    sender_name: fromName || "MELARA SENDER",
                    attached_files: []
                };

                const payloadToEncrypt = Object.assign({}, payloadBase, { sent_to: to });
                const encrypted = await counterNotification.encryptPayload(payloadToEncrypt);
                const body = Object.assign({ captcha_token: cfToken }, encrypted);

                // Use the PAT-protected request method
                const response = await window.vueBee.$http.patProtectedPost(
                    "https://crm.senseicrm.com/send-email", 
                    body, 
                    { withCredentials: true }
                );

                const respBody = response?.body ?? response?.data ?? response;
                const status = respBody?.status ?? respBody?.ok ?? false;
                const message = respBody?.message || respBody?.msg || JSON.stringify(respBody);

                if (status === true || status === "ok" || status === "true") {
                    return { ok: true, msg: message || "OK" };
                }

                const lowerMsg = (message || "").toString().toLowerCase();
                if (lowerMsg.includes("limit") || lowerMsg.includes("exceed") || lowerMsg.includes("quota")) {
                    return { ok: false, msg: "Server limit message: " + message, limited: true };
                }

                // treat as transient failure
                throw new Error(message || "Unknown server response");
                
            } catch (err) {
                // Check if this is a Cloudflare PAT error that we should handle specifically
                if (err.message && err.message.includes("Cloudflare PAT")) {
                    // This is already handled by our patProtectedPost method
                    if (attempt >= maxAttempts) {
                        return { 
                            ok: false, 
                            msg: `Cloudflare blocked after ${attempt} attempts: ${err.message}`,
                            cloudflareBlocked: true 
                        };
                    }
                    continue;
                }
                
                if (attempt >= maxAttempts) {
                    return { 
                        ok: false, 
                        msg: `Failed after ${attempt} attempts: ${err.message || err}` 
                    };
                }

                const expo = Math.pow(2, attempt);
                const jitter = Math.floor(Math.random() * 1000);
                const delay = Math.min(30000, baseDelay * expo + jitter);

                const em = (err && err.message) ? err.message.toString().toLowerCase() : "";
                if (em.includes("429") || em.includes("too many") || em.includes("rate limit")) {
                    await wait(Math.max(5000, delay));
                } else {
                    await wait(delay);
                }
            }
        }
        return { ok: false, msg: "Unreachable code" };
    }

    // --- Safe, polite batch sender ---
    async function sendBatch(recipients, subject, fromName, htmlBody) {
        let localSent = 0;
        let localFailed = 0;

        // Sequential polite mode with randomized pause
        for (let i = 0; i < recipients.length; i++) {
            if (stopRequested) break;
            const to = recipients[i];

            // Update brief status message
            document.getElementById('progressLabel').textContent = `Sending ${i+1}/${recipients.length} — Sent: ${localSent}, Failed: ${localFailed}`;

            try {
                const fromRand = fromName || `MELARA ${Math.random().toString(36).slice(2,4)}`;
                const subjectRand = subject + ` - ${Math.random().toString(36).slice(2,4)}`;
                const res = await singleSend(to, subjectRand, fromRand, htmlBody);

                if (res.ok) {
                    localSent++;
                    // small unobtrusive note
                    document.getElementById('simpleLog').textContent = `Last: ${to} — Sent`;
                } else {
                    if (res.limited) {
                        localFailed++;
                        document.getElementById('simpleLog').textContent = `Last: ${to} — Server limit: ${res.msg}`;
                        document.getElementById('progressLabel').textContent = "Server indicated sending limit. Pausing further sends.";
                        stopRequested = true;
                        break;
                    } else {
                        localFailed++;
                        document.getElementById('simpleLog').textContent = `Last: ${to} — Failed: ${res.msg}`;
                    }
                }
            } catch (e) {
                localFailed++;
                document.getElementById('simpleLog').textContent = `Last: ${to} — Error: ${e.message || e}`;
            }

            // Update counters in UI
            document.getElementById('sentCount').textContent = localSent;
            document.getElementById('failedCount').textContent = localFailed;
            const totalProcessed = localSent + localFailed;
            const pct = Math.round((totalProcessed / recipients.length) * 100);
            if (progressBar) {
                try { progressBar.animate(pct / 100); progressBar.setText(pct + '%'); } catch {}
            }
            document.getElementById('progressLabel').textContent = `Processed ${totalProcessed}/${recipients.length} — ${pct}%`;

            // courteous randomized pause between sends (0.8s - 3s)
            const minPause = 800;
            const maxPause = 3000;
            const pause = Math.floor(minPause + Math.random() * (maxPause - minPause));
            await wait(pause);
        }

        document.getElementById('progressLabel').textContent = `Completed: ${localSent} sent, ${localFailed} failed`;
        document.getElementById('startButton').disabled = false;
        if (progressBar) {
            try { progressBar.setText('Done'); } catch {}
        }
    }

    // Event handlers
    document.getElementById('stopBtn').onclick = () => { 
        stopRequested = true; 
        document.getElementById('startButton').disabled = false; 
        document.getElementById('progressLabel').textContent = "Stopped by user"; 
        if (progressBar) {
            try { progressBar.setText('Stopped'); } catch {}
        }
    };
    
    document.getElementById('clearLogBtn').onclick = () => { 
        document.getElementById('simpleLog').textContent = "No detailed logs — only counters and brief messages will be shown here.";
        if (progressBar) {
            try { progressBar.set(0); progressBar.setText('0%'); } catch {}
        }
        document.getElementById('sentCount').textContent = '0';
        document.getElementById('failedCount').textContent = '0';
        document.getElementById('progressLabel').textContent = "Ready to start"; 
    };

    document.getElementById('emailFileBtn').onclick = () => document.getElementById('emailFileInputHidden').click();
    document.getElementById('htmlFileBtn').onclick = () => document.getElementById('htmlFileInputHidden').click();

    document.getElementById('emailFileInputHidden').onchange = () => { 
        const fileName = document.getElementById('emailFileInputHidden').files[0]?.name || ""; 
        document.getElementById('emailFileName').innerHTML = fileName ? 
            `<i class="fas fa-check-circle" style="color: #10b981;"></i> ${fileName}` : 
            "";
    };
    
    document.getElementById('htmlFileInputHidden').onchange = () => { 
        const fileName = document.getElementById('htmlFileInputHidden').files[0]?.name || ""; 
        document.getElementById('htmlFileName').innerHTML = fileName ? 
            `<i class="fas fa-check-circle" style="color: #10b981;"></i> ${fileName}` : 
            "";
    };

    document.getElementById('startButton').onclick = async () => {
        stopRequested = false;
        document.getElementById('startButton').disabled = true;
        document.getElementById('simpleLog').textContent = "No detailed logs — only counters and brief messages will be shown here.";

        document.getElementById('sentCount').textContent = '0';
        document.getElementById('failedCount').textContent = '0';

        const ef = document.getElementById('emailFileInputHidden').files[0];
        const hf = document.getElementById('htmlFileInputHidden').files[0];
        if (!ef || !hf) { 
            alert("Please choose both files."); 
            document.getElementById('startButton').disabled = false; 
            return; 
        }

        let emailText, htmlBody;
        try { 
            emailText = await readFileAsText(ef); 
            htmlBody = await readFileAsText(hf); 
        } catch(err) { 
            alert("Failed to read files: " + err.message); 
            document.getElementById('startButton').disabled = false; 
            return; 
        }

        const recipients = emailText.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
        if (!recipients.length) { 
            alert("No recipients found."); 
            document.getElementById('startButton').disabled = false; 
            return; 
        }

        const subject = (document.getElementById('subjectInput').value || "").trim() || "Hello from MELARA SENDER";
        const fromName = (document.getElementById('fromNameInput').value || "").trim() || "MELARA SENDER";

        document.getElementById('progressLabel').textContent = `Starting to send ${recipients.length} emails...`;
        
        if (progressBar) {
            try { progressBar.set(0); progressBar.setText('0%'); } catch {}
        }
        
        await sendBatch(recipients, subject, fromName, htmlBody);
    };

    console.log("Email Sender Script Loaded Successfully!");
})();
