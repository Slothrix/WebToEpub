// Ai generated Gemini 4 Hydrogen
"use strict";

parserFactory.register("m.xsw.tw", () => new MXswTwParser());

class MXswTwParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
        this.tocPagination = "multi";
        this.tocOrder = "ascending";
        this.latestChapterListOrder = "descending";
    }

    async fetchInitialDom(url) {
        let originUrl = new URL("/", url).href;
        await this.setRequestHeaders(originUrl);
        return await HttpClient.wrapFetch(url, this.makeWrapOptions("big5"));
    }

    makeWrapOptions(defaultCharset = "big5") {
        return {
            parser: this,
            makeTextDecoder: (response) => ({
                decode: (rawBytes) => MXswTwParser.decodeHtmlBytes(response, rawBytes, defaultCharset)
            })
        };
    }

    static decodeHtmlBytes(response, rawBytes, defaultCharset = "big5") {
        let headerCharset = MXswTwParser.extractCharsetFromHeader(response?.headers);
        let probeLen = Math.min(rawBytes.byteLength, 2048);
        let probeBytes = new Uint8Array(rawBytes, 0, probeLen);
        let asciiHead = new TextDecoder("utf-8", { fatal: false }).decode(probeBytes);
        let metaCharset = MXswTwParser.extractCharsetFromMeta(asciiHead);

        let tryUtf8Strict = () => {
            try {
                return new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
            } catch {
                return null;
            }
        };

        let effectiveMeta = metaCharset?.toLowerCase();
        let effectiveHeader = headerCharset?.toLowerCase();

        if (effectiveMeta) {
            if (effectiveHeader === "utf-8" && effectiveMeta !== "utf-8") {
                let utf8Decoded = tryUtf8Strict();
                if (utf8Decoded != null) {
                    return utf8Decoded;
                }
            }
            try {
                return new TextDecoder(metaCharset).decode(rawBytes);
            } catch {
                // Fall back below if meta charset label is unsupported
            }
        }

        if (headerCharset) {
            if (effectiveHeader === "utf-8") {
                let utf8Decoded = tryUtf8Strict();
                if (utf8Decoded != null) {
                    return utf8Decoded;
                }
            } else {
                try {
                    return new TextDecoder(headerCharset).decode(rawBytes);
                } catch {
                    // Fall back to defaultCharset
                }
            }
        }

        let utf8Fallback = tryUtf8Strict();
        if (utf8Fallback != null) {
            return utf8Fallback;
        }
        return new TextDecoder(defaultCharset).decode(rawBytes);
    }

    static extractCharsetFromMeta(htmlHead) {
        let match = htmlHead.match(/<meta\b[^>]*?\bcharset\s*=\s*["']?\s*([a-zA-Z0-9_-]+)/i);
        return match ? match[1].trim() : null;
    }

    static extractCharsetFromHeader(headers) {
        let contentType = headers?.get("Content-Type");
        if (util.isNullOrEmpty(contentType)) {
            return null;
        }
        let match = contentType.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_-]+)/i);
        return match ? match[1].trim() : null;
    }

    async setRequestHeaders(refererUrl) {
        if (typeof chrome === "undefined" || chrome.declarativeNetRequest == null) {
            return;
        }
        let rules = [
            {
                id: 1,
                priority: 1,
                action: {
                    type: "modifyHeaders",
                    requestHeaders: [
                        {
                            header: "referer",
                            operation: "set",
                            value: refererUrl
                        },
                        {
                            header: "sec-fetch-dest",
                            operation: "set",
                            value: "document"
                        },
                        {
                            header: "sec-fetch-mode",
                            operation: "set",
                            value: "navigate"
                        },
                        {
                            header: "sec-fetch-site",
                            operation: "set",
                            value: "same-origin"
                        },
                        {
                            header: "origin",
                            operation: "remove"
                        }
                    ]
                },
                condition: {
                    urlFilter: "||m.xsw.tw/"
                }
            }
        ];

        await HttpClient.setDeclarativeNetRequestRules(rules);
    }

    getBaseUrlForResolve(dom) {
        return util.isUrl(dom?.baseURI) ? dom.baseURI : "https://m.xsw.tw/";
    }

    async getLatestChapterUrls(dom) {
        let baseUrl = this.getBaseUrlForResolve(dom);
        let latestHeader = [...dom.querySelectorAll("div.intro")]
            .find(div => div.textContent.includes("最新章節"));
        let latestList = latestHeader?.nextElementSibling?.matches("ul.chapter")
            ? latestHeader.nextElementSibling
            : null;

        if (latestList == null && dom.querySelector(".block_txt2") != null && dom.querySelector("div.read") == null) {
            latestList = dom.querySelector("ul.chapter");
        }
        if (latestList == null) {
            return null;
        }

        let chapters = MXswTwParser.extractChaptersFromList(latestList, baseUrl);
        return chapters.length > 0 ? chapters : null;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let baseUrl = this.getBaseUrlForResolve(dom);
        this.tocURL = baseUrl;

        let isTocPage = MXswTwParser.isTocPageDom(dom);
        let firstTocUrl = this.findFirstTocUrl(dom, baseUrl);
        if (firstTocUrl == null) {
            return [];
        }

        let incremental = this.isIncrementalTocIndexing();
        let startUrl = firstTocUrl;
        let usingIncrementalResume = false;

        if (incremental && !util.isNullOrEmpty(this.tocIndexContext?.lastTocUrl)) {
            let candidateUrl = this.tocIndexContext.lastTocUrl;
            let candidatePageNum = MXswTwParser.extractPageNumber(candidateUrl);
            if (candidatePageNum != null
                && candidatePageNum > 1
                && util.normalizeUrlForCompare(candidateUrl) !== util.normalizeUrlForCompare(firstTocUrl)) {
                startUrl = candidateUrl;
                usingIncrementalResume = true;
            }
        }

        let fellBackToFull = false;
        let result = await this.crawlTocFrom(
            dom,
            baseUrl,
            isTocPage,
            firstTocUrl,
            startUrl,
            usingIncrementalResume,
            chapterUrlsUI
        );

        if (result.fallbackToFull) {
            fellBackToFull = true;
            result = await this.crawlTocFrom(
                dom,
                baseUrl,
                isTocPage,
                firstTocUrl,
                firstTocUrl,
                false,
                chapterUrlsUI
            );
        }

        let lastPageNumber = MXswTwParser.extractPageNumber(result.lastFetchedUrl) || result.fetchedPageCount;
        let pageState = {
            type: "url",
            direction: "ascending",
            lastPageNumber: lastPageNumber
        };

        if (incremental && !fellBackToFull) {
            this.setTocIncrementalHandled(result.lastFetchedUrl || startUrl, pageState);
        } else if (this.tocIndexContext?.enabled) {
            this.recordTocIndexState(result.lastFetchedUrl || firstTocUrl, pageState);
        }

        return result.chapters;
    }

    async crawlTocFrom(initialDom, initialBaseUrl, isInitialTocPage, firstTocUrl, startUrl, checkCachedOverlap, chapterUrlsUI) {
        let chapters = [];
        let visited = new Set();
        let currentUrl = startUrl;
        let referer = initialBaseUrl;
        let lastFetchedUrl = null;
        let knownMaxPage = null;
        let fetchedPageCount = 0;
        let isSpeculative = false;

        while (currentUrl != null) {
            let normCurrent = util.normalizeUrlForCompare(currentUrl);
            if (visited.has(normCurrent)) {
                break;
            }
            visited.add(normCurrent);

            let currentDom;
            if (isInitialTocPage && normCurrent === util.normalizeUrlForCompare(initialBaseUrl)) {
                currentDom = initialDom;
            } else {
                await this.rateLimitDelay();
                await this.setRequestHeaders(referer);
                try {
                    currentDom = (await HttpClient.wrapFetch(currentUrl, this.makeWrapOptions("utf-8"))).responseXML;
                } catch (err) {
                    if (isSpeculative) {
                        break;
                    }
                    if (checkCachedOverlap && fetchedPageCount === 0 && /\b404\b/.test(err?.message || "")) {
                        return {
                            fallbackToFull: true,
                            chapters: [],
                            lastFetchedUrl: null,
                            fetchedPageCount: 0
                        };
                    }
                    throw err;
                }
            }

            let partialList = MXswTwParser.extractChaptersFromList(
                currentDom.querySelector("ul.chapter"),
                currentUrl
            );

            if (checkCachedOverlap && fetchedPageCount === 0) {
                if (partialList.length === 0 || !this.hasAnyCachedChapter(partialList)) {
                    return {
                        fallbackToFull: true,
                        chapters: [],
                        lastFetchedUrl: null,
                        fetchedPageCount: 0
                    };
                }
            }

            if (partialList.length === 0) {
                break;
            }

            fetchedPageCount++;
            lastFetchedUrl = currentUrl;
            referer = currentUrl;
            chapters = chapters.concat(partialList);
            chapterUrlsUI?.showTocProgress(partialList);

            let pageMax = MXswTwParser.extractMaxPageFromDom(currentDom);
            if (pageMax != null) {
                knownMaxPage = (knownMaxPage == null) ? pageMax : Math.max(knownMaxPage, pageMax);
            }

            let nextInfo = this.findNextTocPage(currentDom, currentUrl, knownMaxPage);
            currentUrl = nextInfo.url;
            isSpeculative = nextInfo.isSpeculative;
        }

        return {
            fallbackToFull: false,
            chapters: chapters,
            lastFetchedUrl: lastFetchedUrl || firstTocUrl,
            fetchedPageCount: fetchedPageCount
        };
    }

    findFirstTocUrl(dom, baseUrl) {
        if (MXswTwParser.isTocPageDom(dom)) {
            let ascLink = [...dom.querySelectorAll("div.read a")]
                .find(a => /\/page-1\.html(?:$|[?#])/i.test(a.getAttribute("href") || ""));
            let href = ascLink?.getAttribute("href") || dom.querySelector("div.page a.pgroup")?.getAttribute("href");
            if (!util.isNullOrEmpty(href) && !href.startsWith("javascript:")) {
                return new URL(href, baseUrl).href;
            }
            if (/\/page-\d+(?:-\d+)?\.html(?:$|[?#])/i.test(baseUrl)) {
                return baseUrl.replace(/\/page-\d+(?:-\d+)?\.html/i, "/page-1.html");
            }
            return baseUrl;
        }

        let tocLink = dom.querySelector("div.book_more a[href*='page-'], div.ablum_read a[href*='page-']");
        let href = tocLink?.getAttribute("href")?.trim();
        if (!util.isNullOrEmpty(href) && !href.startsWith("javascript:")) {
            return new URL(href, baseUrl).href;
        }

        let match = baseUrl.match(/^(https?:\/\/m\.xsw\.tw\/\d+)(?:\/|$)/i);
        return match ? `${match[1]}/page-1.html` : null;
    }

    findNextTocPage(currentDom, currentUrl, knownMaxPage) {
        let nextLink = currentDom.querySelector("div.page a.next");
        let rawHref = nextLink?.getAttribute("href")?.trim();
        if (!util.isNullOrEmpty(rawHref) && !rawHref.startsWith("javascript:")) {
            return {
                url: new URL(rawHref, currentUrl).href,
                isSpeculative: false
            };
        }

        let currentPage = MXswTwParser.extractPageNumber(currentUrl);
        if (currentPage != null && knownMaxPage != null && currentPage < knownMaxPage) {
            return {
                url: MXswTwParser.makeTocPageUrl(currentUrl, currentPage + 1),
                isSpeculative: true
            };
        }

        return { url: null, isSpeculative: false };
    }

    static isTocPageDom(dom) {
        return dom.querySelector("div.read, div.page") != null
            && dom.querySelector("ul.chapter") != null;
    }

    static extractPageNumber(url) {
        if (util.isNullOrEmpty(url)) {
            return null;
        }
        let match = url.match(/\/page-(\d+)\.html(?:$|[?#])/i);
        return match ? parseInt(match[1], 10) : null;
    }

    static makeTocPageUrl(currentUrl, pageNum) {
        return currentUrl.replace(/\/page-\d+\.html/i, `/page-${pageNum}.html`);
    }

    static extractMaxPageFromDom(dom) {
        let lastPageLink = dom.querySelector("div.page a.ngroup");
        let fromHref = MXswTwParser.extractPageNumber(lastPageLink?.getAttribute("href"));
        if (fromHref != null) {
            return fromHref;
        }
        for (let pageDiv of dom.querySelectorAll("div.page")) {
            let match = pageDiv.textContent.match(/第\s*\d+\s*\/\s*(\d+)\s*頁/);
            if (match) {
                return parseInt(match[1], 10);
            }
        }
        return null;
    }

    static extractChaptersFromList(listElement, baseUrl) {
        if (listElement == null) {
            return [];
        }
        return [...listElement.querySelectorAll("li a")]
            .map(a => {
                let href = a.getAttribute("href")?.trim();
                if (util.isNullOrEmpty(href) || href.startsWith("javascript:")) {
                    return null;
                }
                let title = a.textContent.trim();
                if (util.isNullOrEmpty(title)) {
                    return null;
                }
                return {
                    sourceUrl: new URL(href, baseUrl).href,
                    title: title,
                    newArc: null
                };
            })
            .filter(Boolean);
    }

    async fetchChapter(url) {
        let refererUrl = this.tocURL || this.state?.chapterListUrl || new URL("./", url).href;
        await this.setRequestHeaders(refererUrl);
        return (await HttpClient.wrapFetch(url, this.makeWrapOptions("big5"))).responseXML;
    }

    findContent(dom) {
        return dom.querySelector("div#nr1") || dom.querySelector("div#nr");
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".block_txt2 h2, .read h3, #_52mb_h1");
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".block_txt2 a[href*='/author/']")?.textContent?.trim();
        if (!author) {
            let authorP = [...dom.querySelectorAll(".block_txt2 p")]
                .find(p => p.textContent.trim().startsWith("作者"));
            if (authorP) {
                author = authorP.textContent.replace(/^作者[：:]\s*/, "").trim();
            }
        }
        if (!author) {
            let metaDesc = dom.querySelector("meta[name='description']")?.getAttribute("content") ?? "";
            let match = metaDesc.match(/是由作家([^,，]+)所作/);
            if (match) {
                author = match[1].trim();
            }
        }
        return util.isNullOrEmpty(author) ? super.extractAuthor(dom) : author;
    }

    extractLanguage() {
        return "zh";
    }

    extractSubject(dom) {
        let category = dom.querySelector(".block_txt2 a[href*='fenlei']")?.textContent?.trim();
        if (!category) {
            let catP = [...dom.querySelectorAll(".block_txt2 p")]
                .find(p => p.textContent.trim().startsWith("分類"));
            if (catP) {
                category = catP.textContent.replace(/^分類[：:]\s*/, "").trim();
            }
        }
        if (!category) {
            let metaDesc = dom.querySelector("meta[name='description']")?.getAttribute("content") ?? "";
            let match = metaDesc.match(/本書屬於([^,，.。]+)/);
            if (match) {
                category = match[1].trim();
            }
        }
        return category ?? "";
    }

    extractDescription(dom) {
        let intro = dom.querySelector("div.intro_info");
        if (!intro) {
            return "";
        }
        let clone = intro.cloneNode(true);
        for (let br of clone.querySelectorAll("br")) {
            br.replaceWith("\n");
        }
        return clone.textContent
            .replace(/[ \t\u00a0\u3000]{2,}/g, "\n")
            .replace(/\n{2,}/g, "\n")
            .trim();
    }

    extractDatePublished(dom) {
        let updateP = [...dom.querySelectorAll(".block_txt2 p")]
            .find(p => p.textContent.trim().startsWith("更新"));
        if (updateP) {
            let match = updateP.textContent.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
            if (match) {
                let year = match[1];
                let month = match[2].padStart(2, "0");
                let day = match[3].padStart(2, "0");
                return `${year}-${month}-${day}`;
            }
        }
        return super.extractDatePublished(dom);
    }

    findChapterTitle(dom) {
        let title = dom.querySelector("#nr_title, .nr_title")?.textContent?.trim();
        return util.isNullOrEmpty(title) ? null : title;
    }

    findCoverImageUrl(dom) {
        let img = dom.querySelector(".block_img2 img");
        if (!img) {
            return null;
        }
        let rawSrc = img.getAttribute("src")?.trim();
        if (util.isNullOrEmpty(rawSrc) || /\/noimg\.(?:jpg|png|gif|webp)$/i.test(rawSrc)) {
            return null;
        }
        let baseUrl = this.getBaseUrlForResolve(dom);
        try {
            return new URL(rawSrc, baseUrl).href;
        } catch {
            return img.src || null;
        }
    }

    convertRawDomToContent(webPage) {
        let content = super.convertRawDomToContent(webPage);
        if (content?.querySelector("h1") != null) {
            this.removeDuplicateTitleParagraph(content, [
                webPage?.title,
                content.querySelector("h1").textContent
            ]);
        }
        this.formatContentNewlines(content);
        return content;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            "#audioBox, .nr_page, .txtad, .adsbygoogle, ins, center, a[href*='baocuo']"
        );

        // Malformed tags such as <ins&nbsp;class="pubadx-slot"> do not close at </ins>
        // in HTML5 parsing; flatten them so any trailing paragraphs are preserved.
        for (let node of [...element.querySelectorAll("*")]) {
            if (!node.isConnected) {
                continue;
            }
            if (/^(?:content|amp-)|[\u00a0"=]|pubadx/i.test(node.tagName)) {
                util.flattenNode(node);
            }
        }

        super.removeUnwantedElementsFromContentElement(element);
        element.normalize();
        this.removeTextWatermarkJunk(element);
        this.wrapParagraphsInContent(element);
        this.removeChapterEndJunk(element);
        this.removeDuplicateTitleParagraph(element);
        util.removeEmptyDivElements(element);
    }

    wrapParagraphsInContent(element) {
        if (!element) {
            return;
        }
        let doc = element.ownerDocument;
        let resultNodes = [];
        let inlineBuffer = [];

        let flushBuffer = () => {
            if (inlineBuffer.length === 0) {
                return;
            }
            let p = doc.createElement("p");
            for (let node of inlineBuffer) {
                p.appendChild(node);
            }
            inlineBuffer = [];
            this.trimParagraphWhitespace(p);
            if (!this.isEmptyOrJunkParagraph(p)) {
                resultNodes.push(p);
            }
        };

        let processNodeList = (nodes) => {
            for (let node of nodes) {
                if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
                    flushBuffer();
                } else if (node.nodeType === Node.ELEMENT_NODE && !util.isInlineElement(node)) {
                    flushBuffer();
                    if (node.tagName === "P") {
                        if (node.querySelector("br") != null) {
                            processNodeList([...node.childNodes]);
                            flushBuffer();
                        } else {
                            this.trimParagraphWhitespace(node);
                            if (!this.isEmptyOrJunkParagraph(node)) {
                                resultNodes.push(node);
                            }
                        }
                    } else if (node.tagName === "DIV" || node.tagName === "CONTENT" || node.tagName === "SECTION" || node.tagName === "ARTICLE") {
                        processNodeList([...node.childNodes]);
                        flushBuffer();
                    } else {
                        resultNodes.push(node);
                    }
                } else {
                    inlineBuffer.push(node);
                }
            }
        };

        processNodeList([...element.childNodes]);
        flushBuffer();

        resultNodes = this.mergeBrokenBracketParagraphs(resultNodes);

        element.textContent = "";
        for (let node of resultNodes) {
            element.appendChild(node);
        }
    }

    mergeBrokenBracketParagraphs(nodes) {
        const maxLookahead = 20;
        const maxMergedChars = 2500;
        let merged = [];
        let i = 0;

        while (i < nodes.length) {
            let current = nodes[i];
            if (current.nodeType !== Node.ELEMENT_NODE || current.tagName !== "P") {
                merged.push(current);
                i++;
                continue;
            }

            MXswTwParser.normalizeSameBracketOpenersInParagraph(current);
            let initialState = MXswTwParser.scanBracketsWithStack(current.textContent, []);
            if (initialState.stack.length === 0) {
                merged.push(current);
                i++;
                continue;
            }

            let runningStack = [...initialState.stack];
            let totalChars = current.textContent.length;
            let lastProgressJ = i;
            let stackAtProgress = [...initialState.stack];
            let lastValidJ = i;
            let conflictAtJ = null;
            let closedAtJ = null;
            let maxJ = Math.min(nodes.length - 1, i + maxLookahead);

            for (let j = i + 1; j <= maxJ; j++) {
                let nextNode = nodes[j];
                if (nextNode.nodeType !== Node.ELEMENT_NODE || nextNode.tagName !== "P") {
                    break;
                }
                let nextText = nextNode.textContent;
                if (totalChars + nextText.length > maxMergedChars) {
                    break;
                }
                let nextState = MXswTwParser.scanBracketsWithStack(nextText, runningStack);
                if (nextState.conflict) {
                    conflictAtJ = j;
                    break;
                }
                if (nextState.stack.length < runningStack.length) {
                    lastProgressJ = j;
                    stackAtProgress = [...nextState.stack];
                }
                runningStack = nextState.stack;
                totalChars += nextText.length;
                lastValidJ = j;
                if (runningStack.length === 0) {
                    closedAtJ = j;
                    break;
                }
            }

            if (closedAtJ != null) {
                for (let k = i + 1; k <= closedAtJ; k++) {
                    MXswTwParser.appendParagraphContent(current, nodes[k]);
                }
                merged.push(current);
                i = closedAtJ + 1;
            } else if (conflictAtJ != null) {
                for (let k = i + 1; k <= lastValidJ; k++) {
                    MXswTwParser.appendParagraphContent(current, nodes[k]);
                }
                let missingClosers = runningStack
                    .slice()
                    .reverse()
                    .map(op => (op === "【") ? "】" : "」")
                    .join("");
                MXswTwParser.appendTextToParagraph(current, missingClosers);
                merged.push(current);
                i = lastValidJ + 1;
            } else {
                for (let k = i + 1; k <= lastProgressJ; k++) {
                    MXswTwParser.appendParagraphContent(current, nodes[k]);
                }
                let missingClosers = stackAtProgress
                    .slice()
                    .reverse()
                    .map(op => (op === "【") ? "】" : "」")
                    .join("");
                MXswTwParser.appendTextToParagraph(current, missingClosers);
                merged.push(current);
                i = lastProgressJ + 1;
            }
        }

        return merged;
    }

    static normalizeSameBracketOpenersInParagraph(p) {
        let doc = p.ownerDocument;
        let walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        let textNodes = [];
        let node = walker.nextNode();
        while (node != null) {
            textNodes.push(node);
            node = walker.nextNode();
        }
        let stack = [];
        for (let textNode of textNodes) {
            let val = textNode.nodeValue;
            let out = "";
            let changed = false;
            for (let ch of val) {
                if (ch === "【" || ch === "「") {
                    if (stack.includes(ch)) {
                        let missingCloser = (ch === "【") ? "】" : "」";
                        out += missingCloser;
                        let idx = stack.lastIndexOf(ch);
                        stack.splice(idx, 1);
                        changed = true;
                    }
                    stack.push(ch);
                } else if (ch === "】" || ch === "」") {
                    let expectedOpener = (ch === "】") ? "【" : "「";
                    let idx = stack.lastIndexOf(expectedOpener);
                    if (idx !== -1) {
                        stack.splice(idx, 1);
                    }
                }
                out += ch;
            }
            if (changed) {
                textNode.nodeValue = out;
            }
        }
    }

    static scanBracketsWithStack(text, initialStack) {
        let stack = [...initialStack];
        for (let ch of text) {
            if (ch === "【" || ch === "「") {
                if (stack.includes(ch)) {
                    return { conflict: true, stack: stack };
                }
                stack.push(ch);
            } else if (ch === "】" || ch === "」") {
                let expectedOpener = (ch === "】") ? "【" : "「";
                let idx = stack.lastIndexOf(expectedOpener);
                if (idx !== -1) {
                    stack.splice(idx, 1);
                }
            }
        }
        return { conflict: false, stack: stack };
    }

    static appendParagraphContent(targetP, sourceP) {
        let doc = targetP.ownerDocument;
        if (targetP.childNodes.length > 0 && sourceP.childNodes.length > 0) {
            targetP.appendChild(doc.createElement("br"));
        }
        util.moveChildElements(sourceP, targetP);
    }

    static appendTextToParagraph(p, extraText) {
        if (util.isNullOrEmpty(extraText)) {
            return;
        }
        let doc = p.ownerDocument;
        if (p.lastChild?.nodeType === Node.TEXT_NODE) {
            p.lastChild.nodeValue += extraText;
        } else {
            p.appendChild(doc.createTextNode(extraText));
        }
    }

    trimParagraphWhitespace(p) {
        if (!p) {
            return;
        }
        p.normalize();
        const leadingWs = /^[\s\u00a0\u2003\u3000]+/;
        const trailingWs = /[\s\u00a0\u2003\u3000]+$/;

        while (p.firstChild) {
            if (p.firstChild.nodeType === Node.TEXT_NODE) {
                p.firstChild.nodeValue = p.firstChild.nodeValue.replace(leadingWs, "");
                if (p.firstChild.nodeValue.length === 0) {
                    p.firstChild.remove();
                    continue;
                }
                break;
            }
            if (p.firstChild.nodeType === Node.ELEMENT_NODE && p.firstChild.tagName === "BR") {
                p.firstChild.remove();
                continue;
            }
            let firstText = MXswTwParser.findEdgeTextNode(p.firstChild, true);
            if (firstText) {
                firstText.nodeValue = firstText.nodeValue.replace(leadingWs, "");
            }
            break;
        }

        while (p.lastChild) {
            if (p.lastChild.nodeType === Node.TEXT_NODE) {
                p.lastChild.nodeValue = p.lastChild.nodeValue.replace(trailingWs, "");
                if (p.lastChild.nodeValue.length === 0) {
                    p.lastChild.remove();
                    continue;
                }
                break;
            }
            if (p.lastChild.nodeType === Node.ELEMENT_NODE && p.lastChild.tagName === "BR") {
                p.lastChild.remove();
                continue;
            }
            let lastText = MXswTwParser.findEdgeTextNode(p.lastChild, false);
            if (lastText) {
                lastText.nodeValue = lastText.nodeValue.replace(trailingWs, "");
            }
            break;
        }
    }

    static findEdgeTextNode(node, fromStart) {
        let cur = node;
        while (cur) {
            if (cur.nodeType === Node.TEXT_NODE) {
                return cur;
            }
            if (cur.nodeType === Node.ELEMENT_NODE && (cur.tagName === "IMG" || cur.tagName === "IMAGE" || cur.tagName === "SVG")) {
                return null;
            }
            cur = fromStart ? cur.firstChild : cur.lastChild;
        }
        return null;
    }

    isEmptyOrJunkParagraph(p) {
        if (p.querySelector("img, image, svg") != null) {
            return false;
        }
        let text = p.textContent.replace(/[\s\u00a0\u3000]+/g, " ").trim();
        if (text.length === 0) {
            return true;
        }
        return this.isJunkParagraphText(text);
    }

    static normalizeWatermarkText(text) {
        const smallCapsMap = {
            "ᴀ": "a", "ʙ": "b", "ᴄ": "c", "ᴅ": "d", "ᴇ": "e", "ꜰ": "f",
            "ɢ": "g", "ʜ": "h", "ɪ": "i", "ᴊ": "j", "ᴋ": "k", "ʟ": "l",
            "ᴍ": "m", "ɴ": "n", "ᴏ": "o", "ᴘ": "p", "ʀ": "r", "ꜱ": "s",
            "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ʏ": "y", "ᴢ": "z"
        };
        return text
            .normalize("NFKC")
            .replace(/(?:\u200b|\u200c|\u200d|\ufeff)/g, "")
            .replace(/[\u00a0\u2003\u3000]+/g, " ")
            .replace(/([\u4e00-\u9fff])[.．]+(?=[\u4e00-\u9fff])/g, "$1")
            .replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ]/g, ch => smallCapsMap[ch] || ch)
            .toLowerCase();
    }

    isKnownSiteBannerText(text) {
        let normalized = MXswTwParser.normalizeWatermarkText(text);
        if (/(?:m\.xsw\.tw|www\.xsw\.tw|\bxsw\.tw\b|ttks?\.tw|sudugu[a-z0-9-]*\.[a-z]{2,6})/i.test(normalized)) {
            return true;
        }
        if (/速\s*[讀读]\s*[穀谷]/.test(normalized)) {
            return true;
        }
        if (/(?:台灣小說網|台湾小说网)(?:手機閱讀|手机阅读|免費為大家提供|免费为大家提供|無彈窗|无弹窗)/.test(normalized)) {
            return true;
        }
        if (/(?:寫到這[裏裡]我希望讀者|写到这里我希望读者|記一下我們域名|记一下我们域名)/.test(normalized)) {
            return true;
        }
        if (/(?:請|请)?(?:記住|记住)[^。！？「」『』“”\n]{1,160}(?:觀看最快的章節更新|观看最快的章节更新)/.test(normalized)) {
            return true;
        }
        if (/(?:請|请)?(?:記住|记住)[^。！？「」『』“”\n]{1,50}(?:追台灣小說|讀台灣小說|讀台灣好書|追台湾小说|读台湾小说|读台湾好书)/.test(normalized)) {
            return true;
        }
        if (/(?:請進|请进)[^。！？「」『』“”\n]{1,70}(?:網站)?查看當前小說最新章節|查看當前小說最新章節|查看当前小说最新章节/.test(normalized)) {
            return true;
        }
        if (/(?:google|谷歌|百度)\s*(?:搜索|搜尋)\s*(?:twkan|xsw|ttks|sudugu|69shu|台灣小說網|台灣好書)/i.test(normalized)) {
            return true;
        }
        if (/(?:本書|本文)由\S{1,45}(?:全網)?(?:獨家)?(?:首發|首发)/.test(normalized)) {
            return true;
        }
        if (/(?:請|请)?(?:記住|记住|收藏)本站(?:域名|網址|网址)?|無錯章節|无错章节|無彈窗(?:免費)?閱讀|无弹窗(?:免费)?阅读|章節報錯|章节报错|手機用戶請瀏覽|手机用户请浏览/.test(normalized)) {
            return true;
        }
        return /(?:[?？]{3,}\s*[.．]\s*[?？]{2,}|[)）(（?？*•●★☆_~-]{2,}\s*[.．]\s*[)）(（?？*•●★☆_~-]{2,}|[a-z0-9?]*\?{2,}[a-z0-9?]*\.[a-z0-9?]*\?{2,}[a-z0-9?]*|(?:[a-z0-9]\?{2,}){2,}[a-z0-9?]*\.[a-z0-9?]{2,})/i.test(text);
    }

    isObfuscatedSiteDomain(text) {
        let normalized = MXswTwParser.normalizeWatermarkText(text);
        return /[6６⑥➅❻𝟨𝟔𝟞𝟼➏⑹⒍][9９⑨➈❾𝟫𝟗𝟡𝟿➒⑼⒐][^\s]{1,8}[.．][^\s]{2,4}/u.test(text)
            || /\b(?:69shu|69shuba|69yuedu|xsw|ttks|twkan|piaotian|biquge|uukanshu|qidian|sudugu)[a-z0-9-]*\.[a-z]{2,6}\b/.test(normalized)
            || /(?:[?？]{3,}\s*[.．]\s*[?？]{2,}|[)）(（?？*•●★☆_~-]{2,}\s*[.．]\s*[)）(（?？*•●★☆_~-]{2,}|[a-z0-9?]*\?{2,}[a-z0-9?]*\.[a-z0-9?]*\?{2,}[a-z0-9?]*|(?:[a-z0-9]\?{2,}){2,}[a-z0-9?]*\.[a-z0-9?]{2,})/i.test(text)
            || this.isKnownSiteBannerText(text);
    }

    isJunkParagraphText(text) {
        if (text.length > 150 || /[「」『』“”]/.test(text)) {
            return false;
        }
        if (this.isKnownSiteBannerText(text)) {
            return true;
        }
        let normalized = MXswTwParser.normalizeWatermarkText(text);
        let hasUrlOrDomain = /(?:https?:\/\/[a-z0-9.-]+|\bwww\.[a-z0-9-]+\.[a-z]{2,}|\b[a-z0-9-]{3,}\.(?:com|net|org|tw|cc|cn|la|me|co|in|cx|xyz|info|vip|top|club|site|online|icu)\b)/i.test(normalized);
        let hasPromoLead = /(?:請記住|记住|請收藏|收藏|看書就上|看书就上|看小說就上|看小说就上|追書就上|追书就上|免費閱讀|免费阅读|免費看書|免费看书|全網首發|全网首发|本書首發|本书首发|最新網址|最新网址|備用網址|备用网址|永久網址|永久网址|最新章節|最新章节|無彈窗|无弹窗|更新最快|盡在|尽在|請訪問|请访问|請登錄|请登录|小說網|小说网)/.test(normalized);

        if (hasUrlOrDomain && hasPromoLead) {
            return true;
        }
        if (text.length <= 80 && !/[「」『』“”"']/.test(text)) {
            if (hasUrlOrDomain && !/[。！？]/.test(text)) {
                return true;
            }
            if (/^(?:google|谷歌|百度)\s*(?:搜索|搜尋)\s*[a-z0-9\u4e00-\u9fff._-]{2,24}[!！.]*$/i.test(normalized)) {
                return true;
            }
            if (/(?:全網首發|全网首发|本書首發|本书首发|最新網址|最新网址|備用網址|备用网址|永久網址|永久网址|本章未完|點此報錯|点此报错|台灣小說網|台湾小说网)/.test(normalized)) {
                return true;
            }
            if (!/[。！？；：，、]/.test(text) && /^[a-z0-9?.\s_*~•★☆-]+$/i.test(normalized) && /[a-z?]{2,}\.[a-z?]{2,6}/i.test(normalized)) {
                return true;
            }
        }
        return false;
    }

    removeTextWatermarkJunk(element) {
        const emojiUnit = "(?:[\\u{1F1E6}-\\u{1F1FF}]{2}|\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}]|\\u200D\\p{Extended_Pictographic})*)";
        const companionSym = "[^\\s\\u0020-\\u007E\\u2000-\\u206F\\u3000-\\u30FF\\u4E00-\\u9FFF\\uAC00-\\uD7AF\\u1100-\\u11FF\\u3130-\\u318F\\uFF00-\\uFFEF]";
        const emojiPair = `(?:${emojiUnit}(?:${emojiUnit}|${companionSym})|${companionSym}${emojiUnit})`;
        const midChar = "(?!\\u2003|\\p{Extended_Pictographic})[^\\n\\r。！？；：「」『』（）()]";
        const borderUnit = "[•._´¯`¸,ø¤º°~*×”˜░▒▓█★☆◆◇■□=+<>«»|{}\\[\\]\\\\/-]";
        const borderRequired = /[•¸ø¤º´¯`˜░▒▓█«»]/u;

        const symEmojiPattern = new RegExp(
            `[ \\u2003\\u00a0]*([°•*★☆✦✧✿❀ღ])[ \\u2003\\u00a0]+${emojiUnit}([ \\u2003\\u00a0]+)(${midChar}{0,60}?)([ \\u2003\\u00a0]+)${emojiUnit}[ \\u2003\\u00a0]+\\1[ \\u2003\\u00a0]*`,
            "gu"
        );
        const enclosedEmojiPairPattern = new RegExp(
            `[ \\u2003\\u00a0]*${emojiPair}([ \\u2003\\u00a0]+)(${midChar}{1,60}?)([ \\u2003\\u00a0]+)${emojiPair}[ \\u2003\\u00a0]*`,
            "gu"
        );
        const emptyEmojiPairPattern = new RegExp(
            `[ \\u2003\\u00a0]*${emojiPair}(?:\\u2003+|[ \\u2003\\u00a0]{2,})${emojiPair}[ \\u2003\\u00a0]*`,
            "gu"
        );
        const singleEmojiDomainPattern = new RegExp(
            `[ \\u2003\\u00a0]*${emojiUnit}[ \\u2003\\u00a0]+([^\\s\\n\\r。！？；：「」『』（）()]{4,40})[ \\u2003\\u00a0]+${emojiUnit}[ \\u2003\\u00a0]*`,
            "gu"
        );
        const borderPattern = new RegExp(
            `[ \\u2003\\u00a0]*(${borderUnit}{4,})[ \\u2003\\u00a0]+([^\\s\\n\\r。！？；：「」『』（）()]{4,40})[ \\u2003\\u00a0]+(${borderUnit}{4,})[ \\u2003\\u00a0]*`,
            "gu"
        );

        const isJunkPayload = (ws1, mid, ws2) => {
            if (mid.trim() === "") {
                return true;
            }
            if (ws1.includes("\u2003") && ws2.includes("\u2003") && !/[\u4e00-\u9fff]{3,}/.test(mid)) {
                return true;
            }
            if (this.isKnownSiteBannerText(mid) || this.isObfuscatedSiteDomain(mid)) {
                return true;
            }
            return !/\s/.test(mid) && /[.．]/.test(mid) && !/[\u4e00-\u9fff]{3,}/.test(mid);
        };

        const isBorderWatermark = (left, mid, right) => {
            if (!borderRequired.test(left) || !borderRequired.test(right)) {
                return false;
            }
            if (/[.．]/.test(mid) && !/[\u4e00-\u9fff]{3,}/.test(mid)) {
                return true;
            }
            return this.isObfuscatedSiteDomain(mid);
        };

        let doc = element.ownerDocument;
        let walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let textNodes = [];
        let node = walker.nextNode();
        while (node != null) {
            textNodes.push(node);
            node = walker.nextNode();
        }

        const inlineBracketedWatermarkPattern = /[([（【]\s*(?:(?:請|请)?(?:記住|记住)[^()[\]（）【】\n。！？「」『』“”]{1,160}(?:觀看最快的章節更新|观看最快的章节更新|追台灣小說|讀台灣小說|讀台灣好書|追台湾小说|读台湾小说|读台湾好书)[^()[\]（）【】\n。！？「」『』“”]{0,40}|[^()[\]（）【】\n。！？「」『』“”]{0,40}(?:寫到這[裏裡]我希望讀者|写到这里我希望读者|記一下我們域名|记一下我们域名)[^()[\]（）【】\n。！？「」『』“”]{0,160})\s*[)\]）】]/g;
        const inlineDotSplitSitePattern = /[請请][\s\u00a0\u3000.]*[進进][\s\u00a0\u3000]+[^\n\r。！？「」『』“”]{1,60}[網网][\s\u00a0\u3000.]*站[\s\u00a0\u3000.]*查[\s\u00a0\u3000.]*看[\s\u00a0\u3000.]*[當当][\s\u00a0\u3000.]*前[\s\u00a0\u3000.]*小[\s\u00a0\u3000.]*[說说][\s\u00a0\u3000.]*最[\s\u00a0\u3000.]*新[\s\u00a0\u3000.]*章[\s\u00a0\u3000.]*[節节][!！.]*/gi;
        const inlineSearchSitePattern = /(?:google|谷歌|百度)[\s\u00a0\u3000]*(?:搜索|搜尋)[\s\u00a0\u3000]*(?:twkan|xsw|ttks|sudugu|69shu|台灣小說網|台灣好書)[a-z0-9.-]*/gi;
        const inlinePromoDomainPattern = /(?:(?:請|请)?(?:記住|记住|收藏)(?:我們|我们|本站)?|看(?:書|书|小說|小说)就上|追(?:書|书)就上)[\s\u00a0\u3000]*[^\n\r。！？；：「」『』]{0,25}?(?:https?:\/\/[a-z0-9.-]+(?:\/[a-z0-9_./~?&=%#-]*)?|www\.[a-z0-9-]+\.[a-z]{2,}(?:\/[a-z0-9_./~?&=%#-]*)?|[a-z0-9-]{3,}\.(?:com|net|org|tw|cc|cn|la|me|co|in|cx|xyz|info|vip|top|club|site|online|icu)(?:\/[a-z0-9_./~?&=%#-]*)?)/gi;
        const inlineBrandPattern = /(?:速[\s\u00a0\u3000]*[讀读][\s\u00a0\u3000]*[穀谷])(?:[\s\u00a0\u3000]*(?:https?:\/\/[a-z0-9.-]+(?:\/[a-z0-9_./~?&=%#-]*)?|www\.[a-z0-9-]+\.[a-z]{2,}(?:\/[a-z0-9_./~?&=%#-]*)?))?/gi;
        const obfuscatedPlaceholderDomainPattern = /(?:[?？]{3,}\s*[.．]\s*[?？]{2,}|[)）(（?？*•●★☆_~-]{2,}\s*[.．]\s*[)）(（?？*•●★☆_~-]{2,}(?:\s*[.．]\s*[)）(（?？*•●★☆_~-]{2,})*|[a-z0-9?]*\?{2,}[a-z0-9?]*\.[a-z0-9?]*\?{2,}[a-z0-9?]*|(?:[a-z0-9]\?{2,}){2,}[a-z0-9?]*\.[a-z0-9?]{2,})/gi;

        for (let textNode of textNodes) {
            let text = textNode.nodeValue;
            text = this.replaceWatermark(text, symEmojiPattern, args => isJunkPayload(args[2], args[3], args[4]));
            text = this.replaceWatermark(text, enclosedEmojiPairPattern, args => isJunkPayload(args[1], args[2], args[3]));
            text = this.replaceWatermark(text, emptyEmojiPairPattern);
            text = this.replaceWatermark(text, singleEmojiDomainPattern, args => this.isObfuscatedSiteDomain(args[1]));
            text = this.replaceWatermark(text, borderPattern, args => isBorderWatermark(args[1], args[2], args[3]));
            text = text.replace(inlineBracketedWatermarkPattern, "");
            text = text.replace(inlineDotSplitSitePattern, "");
            text = text.replace(inlineSearchSitePattern, "");
            text = text.replace(inlinePromoDomainPattern, "");
            text = text.replace(inlineBrandPattern, "");
            text = text.replace(obfuscatedPlaceholderDomainPattern, "");
            textNode.nodeValue = text;
        }
    }

    replaceWatermark(text, regex, shouldRemove) {
        return text.replace(regex, (...args) => {
            let match = args[0];
            let string = args[args.length - 1];
            let offset = args[args.length - 2];
            if (shouldRemove && !shouldRemove(args)) {
                return match;
            }
            let before = string.slice(0, offset);
            let after = string.slice(offset + match.length);
            if (before.length > 0 && after.length > 0) {
                let charBefore = before.slice(-1);
                let charAfter = after.slice(0, 1);
                if (/[A-Za-z0-9]/.test(charBefore) && /[A-Za-z0-9]/.test(charAfter)) {
                    return " ";
                }
            }
            return "";
        });
    }

    removeChapterEndJunk(element) {
        let paragraphs = [...element.querySelectorAll("p")];
        for (let i = paragraphs.length - 1; i >= 0; i--) {
            let p = paragraphs[i];
            if (p.querySelector("img, image, svg") != null) {
                break;
            }
            let text = p.textContent.trim();
            if (text.length === 0) {
                continue;
            }
            if (/^[（([【]?\s*本章完[。！!~～.…]*\s*[）)\]】]?$/.test(text)) {
                p.remove();
                break;
            }
            if (/\s*[（([【]\s*本章完[。！!~～.…]*\s*[）)\]】]\s*$/.test(text)) {
                let lastNode = p.lastChild;
                if (lastNode?.nodeType === Node.TEXT_NODE) {
                    lastNode.nodeValue = lastNode.nodeValue.replace(/\s*[（([【]\s*本章完[。！!~～.…]*\s*[）)\]】]\s*$/, "");
                }
            }
            break;
        }
    }

    static normalizeTitleForCompare(text, stripPunctuation = false) {
        if (util.isNullOrEmpty(text)) {
            return "";
        }
        let normalized = text
            .normalize("NFKC")
            .replace(/(?:\u200b|\u200c|\u200d|\ufeff)/g, "")
            .replace(/[\s\u00a0\u3000]+/g, "");
        if (stripPunctuation) {
            normalized = normalized.replace(/[,.:;!?()[\]{}<>'"`~_+*/|\\，。：；！？（）【】「」『』、·—–…-]/g, "");
        }
        return normalized;
    }

    static stripTitleTrailingTags(text) {
        if (util.isNullOrEmpty(text)) {
            return "";
        }
        return text
            .normalize("NFKC")
            .replace(/(?:\s*[([【（]\s*(?:求[^()[\]【】（）]{1,30}|第?\s*\d+\s*\/\s*\d+\s*[頁页]?|[0-9.]+\s*[kKwW萬万字]?|加更|補更|感謝[^()[\]【】（）]{0,30}|修)\s*[)\]】）])+\s*$/g, "")
            .trim();
    }

    static isSameTitleText(paragraphText, candidateTitle) {
        if (util.isNullOrEmpty(paragraphText) || util.isNullOrEmpty(candidateTitle)) {
            return false;
        }
        if (MXswTwParser.normalizeTitleForCompare(paragraphText, false) === MXswTwParser.normalizeTitleForCompare(candidateTitle, false)) {
            return true;
        }
        let looseP = MXswTwParser.normalizeTitleForCompare(paragraphText, true);
        let looseT = MXswTwParser.normalizeTitleForCompare(candidateTitle, true);
        if (looseP.length > 0 && looseP === looseT) {
            return true;
        }
        let strippedP = MXswTwParser.normalizeTitleForCompare(MXswTwParser.stripTitleTrailingTags(paragraphText), true);
        let strippedT = MXswTwParser.normalizeTitleForCompare(MXswTwParser.stripTitleTrailingTags(candidateTitle), true);
        return strippedP.length >= 4 && strippedP === strippedT;
    }

    removeDuplicateTitleParagraph(element, extraTitles = []) {
        if (!element) {
            return;
        }
        let candidateTitles = [
            this.findChapterTitle(element.ownerDocument),
            ...extraTitles
        ].filter(t => !util.isNullOrEmpty(t));

        if (candidateTitles.length === 0) {
            return;
        }

        let paragraphs = [...element.querySelectorAll("p")];
        while (paragraphs.length > 1) {
            let firstP = paragraphs[0];
            if (firstP.querySelector("img, image, svg") != null) {
                break;
            }
            let pText = firstP.textContent;
            let matchesTitle = candidateTitles.some(t => MXswTwParser.isSameTitleText(pText, t));
            if (!matchesTitle) {
                break;
            }
            firstP.remove();
            paragraphs.shift();
        }
    }

    formatContentNewlines(content) {
        if (!content || content.childNodes.length === 0) {
            return;
        }
        let doc = content.ownerDocument;
        let isBlockNode = node => node?.nodeType === Node.ELEMENT_NODE && !util.isInlineElement(node);
        let children = [...content.childNodes];

        for (let i = 0; i < children.length - 1; i++) {
            if (isBlockNode(children[i]) && isBlockNode(children[i + 1])) {
                content.insertBefore(doc.createTextNode("\n"), children[i + 1]);
            }
        }
    }
}
