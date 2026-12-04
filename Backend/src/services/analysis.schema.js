const findingSchema = {
    type: "object",
    additionalProperties: false,
    required: ["title", "evidence", "explanation", "suggestion", "basis", "priority", "requirementEvidence", "exampleRewrite"],
    properties: {
        title: { type: "string", minLength: 1, maxLength: 100 },
        evidence: { type: ["string", "null"], minLength: 1, maxLength: 500 },
        basis: { type: "string", minLength: 1, maxLength: 30, enum: ["job_requirement", "role_expectation", "resume_clarity"] },
        priority: { type: "string", minLength: 1, maxLength: 10, enum: ["high", "medium", "low"] },
        requirementEvidence: { type: ["string", "null"], minLength: 1, maxLength: 500 },
        explanation: { type: "string", minLength: 1, maxLength: 700 },
        suggestion: { type: "string", minLength: 1, maxLength: 600 },
        exampleRewrite: { type: ["string", "null"], minLength: 1, maxLength: 400 }
    }
};

const requirementSchema = {
    type: "object",
    additionalProperties: false,
    required: ["jobQuote", "resumeQuote", "status", "preferred", "explanation", "nextStep"],
    properties: {
        jobQuote: { type: "string", minLength: 1, maxLength: 300 },
        resumeQuote: { type: ["string", "null"], minLength: 1, maxLength: 300 },
        status: { type: "string", minLength: 1, maxLength: 20, enum: ["supported", "unclear", "no_evidence"] },
        preferred: { type: "boolean" },
        explanation: { type: "string", minLength: 1, maxLength: 220 },
        nextStep: { type: "string", minLength: 1, maxLength: 220 }
    }
};

const optionalWording = /\b(preferred|optional|nice[- ]to[- ]have|not (?:mandatory|required)|does not require)\b/i;

const reportSchema = {
    type: "object",
    additionalProperties: false,
    required: ["headline", "summary", "strengths", "gaps", "screeningConcerns", "limitations", "requirementMap"],
    properties: {
        headline: { type: "string", minLength: 1, maxLength: 120 },
        summary: { type: "string", minLength: 1, maxLength: 1200 },
        strengths: { type: "array", maxItems: 3, items: findingSchema },
        gaps: { type: "array", maxItems: 3, items: findingSchema },
        screeningConcerns: { type: "array", maxItems: 3, items: findingSchema },
        requirementMap: { type: "array", maxItems: 5, items: requirementSchema },
        limitations: { type: "array", minItems: 1, maxItems: 3, items: { type: "string", minLength: 1, maxLength: 500 } }
    }
};

// Validate the small schema above locally too; JSON parsing alone isn't validation.
function matchesSchema(value, schema) {
    if (schema.enum && !schema.enum.includes(value)) return false;
    if (value === null) return Array.isArray(schema.type) && schema.type.includes("null");
    if (schema.type === "boolean") return typeof value === "boolean";
    if (schema.type === "string" || Array.isArray(schema.type)) {
        return typeof value === "string" && value.trim().length >= (schema.minLength || 0) && value.length <= schema.maxLength;
    }
    if (schema.type === "array") {
        return Array.isArray(value) && value.length >= (schema.minItems || 0) && value.length <= schema.maxItems
            && value.every(item => matchesSchema(item, schema.items));
    }
    if (schema.type === "object") {
        return typeof value === "object" && !Array.isArray(value)
            && schema.required.every(key => key === "exampleRewrite" || Object.hasOwn(value, key))
            && Object.keys(value).every(key => Object.hasOwn(schema.properties, key))
            && Object.entries(schema.properties).every(([key, child]) => (key === "exampleRewrite" && value[key] === undefined) || matchesSchema(value[key], child));
    }
    return false;
}

function normalizeText(text) {
    return text
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeTokens(text) {
    return normalizeText(text)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function matchesOrderedSegments(sourceTokens, quoteText) {
    const segments = quoteText
        .split(/\.{3}|…/)
        .map(normalizeTokens)
        .filter(Boolean);
    if (segments.length <= 1) return false;
    let cursor = 0;
    const padded = ` ${sourceTokens} `;
    for (const seg of segments) {
        const needle = ` ${seg} `;
        const idx = padded.indexOf(needle, cursor);
        if (idx === -1) return false;
        cursor = idx + needle.length - 1;
    }
    return true;
}

function matchesCompactSubsequence(sourceTokens, quoteTokens) {
    const sourceWords = sourceTokens.split(" ").filter(Boolean);
    const quoteWords = quoteTokens.split(" ").filter(Boolean);
    if (quoteWords.length < 5 || quoteWords.length > sourceWords.length) return false;
    const maxSpan = Math.max(quoteWords.length * 2, quoteWords.length + 12);
    for (let start = 0; start <= sourceWords.length - quoteWords.length; start++) {
        if (sourceWords[start] !== quoteWords[0]) continue;
        let qi = 1;
        let si = start + 1;
        while (qi < quoteWords.length && si < sourceWords.length && si - start < maxSpan) {
            if (sourceWords[si] === quoteWords[qi]) qi++;
            si++;
        }
        if (qi === quoteWords.length) return true;
    }
    return false;
}

function includesEvidence(sourceText, quoteText) {
    const source = normalizeText(sourceText);
    const quote = normalizeText(quoteText);
    if (!quote) return false;
    if (source.includes(quote)) return true;
    const sourceTokens = normalizeTokens(sourceText);
    const quoteTokens = normalizeTokens(quoteText);
    if (!quoteTokens) return false;
    if (` ${sourceTokens} `.includes(` ${quoteTokens} `)) return true;
    if (quoteTokens.split(" ").length >= 4 && sourceTokens.replace(/ /g, "").includes(quoteTokens.replace(/ /g, ""))) return true;
    if (matchesOrderedSegments(sourceTokens, quote)) return true;
    return matchesCompactSubsequence(sourceTokens, quoteTokens);
}

function diagnoseReportFailure(report, resumeText, jobDescription = "") {
    if (!matchesSchema(report, reportSchema)) return { reason: "schema_mismatch" };
    if (/[\r\n\u2028\u2029]/.test(report.headline)) return { reason: "headline_multiline", detail: report.headline.slice(0, 140) };
    const seen = new Set();
    for (const row of report.requirementMap) {
        const quote = normalizeText(row.jobQuote);
        if (!includesEvidence(jobDescription, row.jobQuote) || seen.has(quote)) return { reason: "req_jobQuote_mismatch", detail: row.jobQuote.slice(0, 140) };
        if (optionalWording.test(quote) && !row.preferred) return { reason: "req_optional_not_marked_preferred", detail: row.jobQuote.slice(0, 140) };
        if (row.status === "no_evidence" ? row.resumeQuote !== null
            : row.resumeQuote === null || !includesEvidence(resumeText, row.resumeQuote)) return { reason: "req_resumeQuote_mismatch", detail: (row.resumeQuote || "").slice(0, 140) };
        seen.add(quote);
    }
    const hasJd = normalizeText(jobDescription).length > 0;
    for (const section of ["strengths", "gaps", "screeningConcerns"]) {
        for (const finding of report[section]) {
            if (section === "strengths" && finding.evidence === null) return { reason: "strength_missing_evidence" };
            if (finding.evidence !== null && !includesEvidence(resumeText, finding.evidence)) return { reason: `${section}_evidence_not_in_resume`, detail: finding.evidence.slice(0, 140) };
            if (finding.basis === "job_requirement") {
                if (!hasJd || finding.requirementEvidence === null || !includesEvidence(jobDescription, finding.requirementEvidence)) return { reason: `${section}_requirementEvidence_mismatch`, detail: (finding.requirementEvidence || "").slice(0, 140) };
                if (finding.priority === "high" && optionalWording.test(finding.requirementEvidence)) return { reason: `${section}_high_priority_on_optional`, detail: finding.requirementEvidence.slice(0, 140) };
            } else if (finding.requirementEvidence !== null || finding.priority === "high") {
                return { reason: `${section}_invalid_basis_or_high_priority`, detail: `${finding.basis}/${finding.priority}` };
            }
            // When a JD is supplied, gaps must refer to its actual requirements.
            if (section === "gaps" && hasJd && finding.basis !== "job_requirement") return { reason: "gaps_not_job_requirement", detail: finding.basis };
            if (section === "gaps" && finding.basis === "resume_clarity") return { reason: "gaps_resume_clarity" };
        }
    }
    return null;
}

function validateReport(report, resumeText, jobDescription = "") {
    return diagnoseReportFailure(report, resumeText, jobDescription) === null;
}

const UNSUPPORTED_STRICT_KEYS = new Set(["minLength", "maxLength", "minItems", "maxItems"]);

function toProviderSchema(schema) {
    if (Array.isArray(schema)) return schema.map(toProviderSchema);
    if (!schema || typeof schema !== "object") return schema;
    const clean = {};
    for (const [key, value] of Object.entries(schema)) {
        if (UNSUPPORTED_STRICT_KEYS.has(key)) continue;
        clean[key] = toProviderSchema(value);
    }
    return clean;
}

const providerReportSchema = toProviderSchema(reportSchema);

module.exports = { reportSchema, providerReportSchema, validateReport, diagnoseReportFailure, normalizeText, includesEvidence };
