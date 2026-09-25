/**
 * SLM Client Engine for ASVA (Tier 2 Generative Remediation)
 * 
 * Supports local on-premise execution (Ollama / vLLM / OpenAI-compatible runners)
 * for data privacy, low-latency, and zero cloud API costs.
 * 
 * Candidate Models for RQ3:
 * 1. LLaMA-3.1 (8B) - Shaikh (2025) Baseline
 * 2. Qwen 2.5 Coder (7B / 3B) - Kumar (2026) Candidate 1
 * 3. IBM Granite 3.3/4.1 Code (8B / 3B) - Cohen et al. (2025) Candidate 2
 */

const http = require('http');
const { slmConfig } = require('../config');

/**
 * Extracts unified diff from model response text.
 */
function extractPatchDiff(text) {
    if (!text || typeof text !== 'string') return '';

    // If enclosed in ```diff ... ``` or ```yaml ... ```
    const codeBlockMatch = text.match(/```(?:diff|yaml|yml|json|[a-z0-9_-]+)?\s*([\s\S]*?)```/i);
    if (codeBlockMatch && codeBlockMatch[1]) {
        return codeBlockMatch[1].trim();
    }

    return text.trim();
}

/**
 * Generates remediation using the local SLM runner.
 * 
 * @param {Object} promptPayload - { systemMessage, userMessage }
 * @param {string} [modelOverride] - Specific model name to query
 * @returns {Promise<{ model: string, patchDiff: string, rawText: string, latencyMs: number, success: boolean, offlineFallback?: boolean }>}
 */
async function querySLM(promptPayload, modelOverride = null) {
    const model = modelOverride || slmConfig.defaultModel;
    const startTime = Date.now();

    // Check if SLM is disabled in configuration
    if (!slmConfig.enabled) {
        return {
            model,
            patchDiff: "",
            rawText: "SLM Remediation is disabled via SLM_ENABLED=false.",
            latencyMs: 0,
            success: false,
            offlineFallback: false
        };
    }

    const payload = JSON.stringify({
        model: model,
        messages: [
            { role: 'system', content: promptPayload.systemMessage },
            { role: 'user', content: promptPayload.userMessage }
        ],
        stream: false,
        options: {
            temperature: 0.1, // Deterministic code generation
            top_p: 0.95
        }
    });

    return new Promise((resolve) => {
        const req = http.request({
            hostname: slmConfig.host,
            port: slmConfig.port,
            path: '/api/chat', // Standard Ollama endpoint
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                const latencyMs = Date.now() - startTime;
                try {
                    const parsed = JSON.parse(data);
                    const rawText = parsed.message?.content || parsed.response || (parsed.choices?.[0]?.message?.content) || '';
                    const patchDiff = extractPatchDiff(rawText);

                    resolve({
                        model: model,
                        patchDiff: patchDiff,
                        rawText: rawText,
                        latencyMs: latencyMs,
                        success: true
                    });
                } catch (parseError) {
                    resolve({
                        model: model,
                        patchDiff: "",
                        rawText: data,
                        latencyMs: latencyMs,
                        success: false,
                        error: `Failed to parse SLM response: ${parseError.message}`
                    });
                }
            });
        });

        req.on('error', (err) => {
            const latencyMs = Date.now() - startTime;
            // Graceful offline fallback: allows service to function during cold-start or when runner is not yet up
            console.warn(`[SLM Warning] Runner at ${slmConfig.host}:${slmConfig.port} unavailable (${err.message}). Returning offline notice.`);
            resolve({
                model: model,
                patchDiff: "",
                rawText: `Local SLM runner offline (${err.message})`,
                latencyMs: latencyMs,
                success: false,
                offlineFallback: true
            });
        });

        req.setTimeout(slmConfig.timeout, () => {
            req.destroy();
            const latencyMs = Date.now() - startTime;
            resolve({
                model: model,
                patchDiff: "",
                rawText: `SLM request timed out after ${slmConfig.timeout}ms`,
                latencyMs: latencyMs,
                success: false,
                error: 'Timeout'
            });
        });

        req.write(payload);
        req.end();
    });
}

module.exports = {
    querySLM,
    extractPatchDiff,
    CANDIDATE_MODELS: slmConfig.candidateModels,
    SLM_CONFIG: slmConfig
};
