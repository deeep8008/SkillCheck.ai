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

function includesEvidence(sourceText, quoteText) {
    const source = normalizeText(sourceText);
    const quote = normalizeText(quoteText);
    if (!quote) return false;
    if (source.includes(quote)) return true;
    const sourceTokens = normalizeTokens(sourceText);
    const quoteTokens = normalizeTokens(quoteText);
    return Boolean(quoteTokens) && ` ${sourceTokens} `.includes(` ${quoteTokens} `);
}

function diagnoseReportFailure(report, resumeText, jobDescription = "") {
    if (!matchesSchema(report, reportSchema)) return "schema_mismatch";
    if (/[\r\n\u2028\u2029]/.test(report.headline)) return "headline_multiline";
    const seen = new Set();
    for (const row of report.requirementMap) {
        const quote = normalizeText(row.jobQuote);
        if (!includesEvidence(jobDescription, row.jobQuote) || seen.has(quote)) return "req_jobQuote_mismatch";
        if (optionalWording.test(quote) && !row.preferred) return "req_optional_not_marked_preferred";
        if (row.status === "no_evidence" ? row.resumeQuote !== null
            : row.resumeQuote === null || !includesEvidence(resumeText, row.resumeQuote)) return "req_resumeQuote_mismatch";
        seen.add(quote);
    }
    const hasJd = normalizeText(jobDescription).length > 0;
    for (const section of ["strengths", "gaps", "screeningConcerns"]) {
        for (const finding of report[section]) {
            if (section === "strengths" && finding.evidence === null) return "strength_missing_evidence";
            if (finding.evidence !== null && !includesEvidence(resumeText, finding.evidence)) return `${section}_evidence_not_in_resume`;
            if (finding.basis === "job_requirement") {
                if (!hasJd || finding.requirementEvidence === null || !includesEvidence(jobDescription, finding.requirementEvidence)) return `${section}_requirementEvidence_mismatch`;
                if (finding.priority === "high" && optionalWording.test(finding.requirementEvidence)) return `${section}_high_priority_on_optional`;
            } else if (finding.requirementEvidence !== null || finding.priority === "high") {
                return `${section}_invalid_basis_or_high_priority`;
            }
            // When a JD is supplied, gaps must refer to its actual requirements.
            if (section === "gaps" && hasJd && finding.basis !== "job_requirement") return "gaps_not_job_requirement";
            if (section === "gaps" && finding.basis === "resume_clarity") return "gaps_resume_clarity";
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
