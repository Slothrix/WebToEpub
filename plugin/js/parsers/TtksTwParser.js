// Ai generated Gemini 4 Hydrogen
"use strict";

parserFactory.register("ttks.tw", () => new TtksTwParser());

class TtksTwParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
        this.tocPagination = "single";
        this.tocOrder = "ascending";
        this.latestChapterListOrder = "descending";
    }

    async getChapterUrls(dom) {
        let baseUrl = util.isUrl(dom.baseURI) ? dom.baseURI : "https://ttks.tw/";
        this.tocURL = baseUrl;

        let tocHeader = [...dom.querySelectorAll("h3.chapters_title")]
            .find(h => h.textContent.trim().endsWith("全部章節"));
        let tocContainer = tocHeader?.nextElementSibling?.classList.contains("chapters_frame")
            ? tocHeader.nextElementSibling
            : [...dom.querySelectorAll("div.chapters_frame")].pop();

        return this.extractChaptersFromContainer(tocContainer, baseUrl);
    }

    async getLatestChapterUrls(dom) {
        let baseUrl = util.isUrl(dom.baseURI) ? dom.baseURI : "https://ttks.tw/";
        let latestHeader = [...dom.querySelectorAll("h3.chapters_title")]
            .find(h => h.textContent.trim().endsWith("最新章節"));
        let latestContainer = latestHeader?.nextElementSibling?.classList.contains("chapters_frame")
            ? latestHeader.nextElementSibling
            : null;

        if (!latestContainer) {
            let frames = [...dom.querySelectorAll("div.chapters_frame")];
            if (frames.length >= 2) {
                latestContainer = frames[0];
            }
        }

        if (!latestContainer) {
            return null;
        }

        let chapters = this.extractChaptersFromContainer(latestContainer, baseUrl);
        return chapters.length > 0 ? chapters : null;
    }

    extractChaptersFromContainer(container, baseUrl) {
        if (!container) {
            return [];
        }
        return [...container.querySelectorAll(".chapter_cell a")]
            .map(a => {
                let href = a.getAttribute("href");
                if (!href || href.startsWith("javascript:")) {
                    return null;
                }
                return {
                    sourceUrl: new URL(href, baseUrl).href,
                    title: this.cleanChapterTitle(a.textContent),
                    newArc: null
                };
            })
            .filter(Boolean);
    }

    cleanChapterTitle(title) {
        if (title == null) {
            return "";
        }
        return String(title)
            .replace(/(?:\s*[（(]\s*(?:第\s*)?\d+\s*\/\s*\d+(?:\s*[頁页])?\s*[）)])+\s*$/g, "")
            .trim();
    }

    async setRequestHeaders(refererUrl) {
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
                    urlFilter: "||ttks.tw/",
                    resourceTypes: ["xmlhttprequest"]
                }
            }
        ];

        await HttpClient.setDeclarativeNetRequestRules(rules);
    }

    async fetchChapter(url) {
        let refererUrl = this.tocURL || this.state?.chapterListUrl || new URL("/", url).href;
        await this.setRequestHeaders(refererUrl);
        if (this.userPreferences?.noContentToError403?.value) {
            return (await HttpClient.wrapFetch(url, { parser: this })).responseXML;
        }
        return (await HttpClient.wrapFetch(url)).responseXML;
    }

    findContent(dom) {
        return dom.querySelector(".frame_body > div.content") || dom.querySelector("div.content");
    }

    extractTitleImpl(dom) {
        let title = dom.querySelector(".novel_info h1")?.textContent;
        if (title == null) {
            title = dom.querySelector("meta[name='og:novel:book_name'], meta[property='og:novel:book_name']")
                ?.getAttribute("content");
        }
        return title != null ? this.cleanChapterTitle(title) : null;
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".novel_info a[href*='searchkey=']")?.textContent?.trim();
        if (!author) {
            let authorLi = [...dom.querySelectorAll(".novel_info li")]
                .find(li => li.querySelector("span")?.textContent?.includes("作者"));
            if (authorLi) {
                author = authorLi.textContent.replace(/^.*?作者[：:]\s*/, "").trim();
            }
        }
        if (!author) {
            author = dom.querySelector("meta[name='og:novel:author'], meta[property='og:novel:author']")
                ?.getAttribute("content")
                ?.trim();
        }
        if (!author || author === "佚名") {
            return "Unknown";
        }
        return author;
    }

    extractLanguage() {
        return "zh";
    }

    extractSubject(dom) {
        let category = dom.querySelector("meta[name='og:novel:category'], meta[property='og:novel:category']")
            ?.getAttribute("content")
            ?.trim();
        if (category) {
            return category;
        }
        let categoryLi = [...dom.querySelectorAll(".novel_info li")]
            .find(li => li.querySelector("span")?.textContent?.includes("類別"));
        if (categoryLi) {
            return categoryLi.textContent.replace(/^.*?類別[：:]\s*/, "").trim();
        }
        return dom.querySelector(".bread_crumbs a[href*='/novel/class/']")?.textContent?.trim() ?? "";
    }

    extractDescription(dom) {
        let paragraphs = [...dom.querySelectorAll(".description > div:not(.ad_300x250) p")]
            .map(p => p.textContent.trim())
            .filter(Boolean);
        if (paragraphs.length > 0) {
            return paragraphs.join("\n");
        }
        return dom.querySelector("meta[name='og:description'], meta[property='og:description'], meta[name='description']")
            ?.getAttribute("content")
            ?.trim() ?? "";
    }

    findChapterTitle(dom) {
        let title = dom.querySelector(".frame_body .title h1") || dom.querySelector(".title h1");
        return title ? this.cleanChapterTitle(title.textContent) : null;
    }

    findCoverImageUrl(dom) {
        let baseUrl = util.isUrl(dom?.baseURI) ? dom.baseURI : "https://ttks.tw/";
        let ogImage = dom.querySelector("meta[name='og:image'], meta[property='og:image']")
            ?.getAttribute("content")
            ?.trim();
        if (ogImage) {
            try {
                return new URL(ogImage, baseUrl).href;
            } catch {
                return ogImage;
            }
        }
        let img = dom.querySelector(".novel_info img, .novel_info amp-img");
        let src = img?.getAttribute("src")?.trim();
        if (src) {
            try {
                return new URL(src, baseUrl).href;
            } catch {
                return src;
            }
        }
        return null;
    }

    customRawDomToContentStep(chapter, content) {
        if (chapter?.title && chapter.title !== "[placeholder]") {
            chapter.title = this.cleanChapterTitle(chapter.title);
        }
        if (content) {
            for (let heading of content.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
                heading.textContent = this.cleanChapterTitle(heading.textContent);
            }
        }
    }

    convertRawDomToContent(webPage) {
        let content = super.convertRawDomToContent(webPage);
        this.formatContentNewlines(content);
        return content;
    }

    formatContentNewlines(content) {
        if (!content || content.childNodes.length === 0) {
            return;
        }
        let doc = content.ownerDocument;
        let isBlockNode = node => node?.nodeType === Node.ELEMENT_NODE && !util.isInlineElement(node);
        let children = [...content.childNodes];

        if (isBlockNode(children[0])) {
            content.insertBefore(doc.createTextNode("\n\n"), children[0]);
        }
        for (let i = 0; i < children.length - 1; i++) {
            if (isBlockNode(children[i]) && isBlockNode(children[i + 1])) {
                content.insertBefore(doc.createTextNode("\n\n"), children[i + 1]);
            }
        }
        if (isBlockNode(children[children.length - 1])) {
            content.appendChild(doc.createTextNode("\n\n"));
        }
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".anchor_bookmark, .txtad, .div_feedback, .social_share_frame, ins, amp-social-share, amp-ad, amp-iframe, amp-consent"
        );
        super.removeUnwantedElementsFromContentElement(element);
        this.removeDoubleBrJunk(element);
        element.normalize();
        this.removeTextWatermarkJunk(element);
        this.removeChapterEndJunk(element);
        util.removeEmptyDivElements(element);
        this.cleanContentWhitespace(element);
        this.removeDuplicateTitleParagraph(element);
    }

    isKnownSiteBannerText(text) {
        let normalized = text
            .normalize("NFKC")
            .replace(/ᴛ/g, "t")
            .replace(/ᴋ/g, "k")
            .replace(/ᴡ/g, "w")
            .replace(/ꜱ/g, "s")
            .toLowerCase();
        return /(?:天天看|本書首發|记住本站|記住本站|無錯章節|無亂序|ttks?\.tw)/.test(normalized);
    }

    isObfuscatedSiteDomain(text) {
        return /[6６⑥➅❻𝟨𝟔𝟞𝟼➏⑹⒍][9９⑨➈❾𝟫𝟗𝟡𝟿➒⑼⒐][^\s]{1,8}[.．][^\s]{2,4}/u.test(text)
            || this.isKnownSiteBannerText(text);
    }

    removeDoubleBrJunk(element) {
        let containers = [element, ...element.querySelectorAll("p, div")];
        for (let container of containers) {
            let nodes = [...container.childNodes];
            for (let i = 0; i < nodes.length; i++) {
                if (nodes[i].nodeType !== Node.ELEMENT_NODE || nodes[i].tagName !== "BR") {
                    continue;
                }
                let j = i + 1;
                while (j < nodes.length && nodes[j].nodeType === Node.TEXT_NODE && util.isStringWhiteSpace(nodes[j].nodeValue)) {
                    j++;
                }
                if (j >= nodes.length || nodes[j].nodeType !== Node.ELEMENT_NODE || nodes[j].tagName !== "BR") {
                    continue;
                }
                let k = j + 1;
                let hasFollowingBlockOrBr = false;
                while (k < nodes.length) {
                    let node = nodes[k];
                    if (node.nodeType === Node.ELEMENT_NODE && (node.tagName === "BR" || !util.isInlineElement(node))) {
                        hasFollowingBlockOrBr = true;
                        break;
                    }
                    k++;
                }
                if (!hasFollowingBlockOrBr) {
                    for (let idx = i; idx < nodes.length; idx++) {
                        nodes[idx].remove();
                    }
                    break;
                }
                let segmentText = nodes.slice(j + 1, k).map(n => n.textContent).join("");
                if (this.isKnownSiteBannerText(segmentText)) {
                    for (let idx = i; idx < k; idx++) {
                        nodes[idx].remove();
                    }
                    i = k - 1;
                }
            }
        }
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

        let doc = element.ownerDocument;
        let walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let textNodes = [];
        let node = walker.nextNode();
        while (node != null) {
            textNodes.push(node);
            node = walker.nextNode();
        }

        const isBorderWatermark = (left, mid, right) => {
            if (!borderRequired.test(left) || !borderRequired.test(right)) {
                return false;
            }
            if (/[.．]/.test(mid) && !/[\u4e00-\u9fff]{3,}/.test(mid)) {
                return true;
            }
            return this.isObfuscatedSiteDomain(mid);
        };

        for (let textNode of textNodes) {
            let text = textNode.nodeValue;
            text = this.replaceWatermark(text, symEmojiPattern, args => isJunkPayload(args[2], args[3], args[4]));
            text = this.replaceWatermark(text, enclosedEmojiPairPattern, args => isJunkPayload(args[1], args[2], args[3]));
            text = this.replaceWatermark(text, emptyEmojiPairPattern);
            text = this.replaceWatermark(text, singleEmojiDomainPattern, args => this.isObfuscatedSiteDomain(args[1]));
            text = this.replaceWatermark(text, borderPattern, args => isBorderWatermark(args[1], args[2], args[3]));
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

    cleanContentWhitespace(element) {
        if (!element) {
            return;
        }
        element.normalize();

        for (let p of [...element.querySelectorAll("p")]) {
            p.removeAttribute("data-num");
            if (p.querySelector("img, image, svg") == null && util.isStringWhiteSpace(p.textContent)) {
                p.remove();
                continue;
            }
            if (p.firstChild?.nodeType === Node.TEXT_NODE && /^\s/.test(p.firstChild.nodeValue)) {
                p.firstChild.nodeValue = p.firstChild.nodeValue.replace(/^\s+/, "");
                if (p.firstChild.nodeValue.length === 0) {
                    p.firstChild.remove();
                }
            }
            if (p.lastChild?.nodeType === Node.TEXT_NODE && /\s$/.test(p.lastChild.nodeValue)) {
                p.lastChild.nodeValue = p.lastChild.nodeValue.replace(/\s+$/, "");
                if (p.lastChild.nodeValue.length === 0) {
                    p.lastChild.remove();
                }
            }
        }

        for (let child of [...element.childNodes]) {
            if (child.nodeType === Node.TEXT_NODE && util.isStringWhiteSpace(child.nodeValue)) {
                let prevIsInline = child.previousSibling != null && util.isInlineElement(child.previousSibling);
                let nextIsInline = child.nextSibling != null && util.isInlineElement(child.nextSibling);
                if (!prevIsInline && !nextIsInline) {
                    child.remove();
                }
            }
        }
    }

    removeDuplicateTitleParagraph(element) {
        let paragraphs = [...element.querySelectorAll("p")];
        if (paragraphs.length <= 1) {
            return;
        }
        let title = this.findChapterTitle(element.ownerDocument);
        if (!title) {
            return;
        }
        let normalize = s => this.cleanChapterTitle(s).replace(/\s+/g, "");
        let firstP = paragraphs[0];
        if (firstP.childElementCount === 0 && normalize(firstP.textContent) === normalize(title)) {
            firstP.remove();
        }
    }
}
