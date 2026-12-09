"use strict";

parserFactory.register("uukanshu.cc", () => new UukanshuParser());

class UukanshuParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.tocPagination = "single";
        this.tocOrder = "ascending";
    }

    /**
     * @override
     * @param { Document } dom 
     */
    async getChapterUrls(dom) {
        let baseUrl = util.isUrl(dom.baseURI) ? dom.baseURI : "https://uukanshu.cc/";
        let anchors = [...dom.querySelectorAll("#list-chapterAll dd a")];
        if (anchors.length === 0) {
            anchors = [...dom.querySelectorAll("#list-chapterAll div a")];
        }
        return anchors
            .map(a => {
                let href = a.getAttribute("href")?.trim();
                if (!href || href.startsWith("javascript:")) {
                    return null;
                }
                try {
                    return {
                        sourceUrl: new URL(href, baseUrl).href,
                        title: a.textContent.trim(),
                        newArc: null
                    };
                } catch {
                    return null;
                }
            })
            .filter(Boolean);
    }

    /**
     * @override
     * @param { Document } dom 
     */
    findContent(dom) {
        return dom.querySelector("div.readcotent, div.readcontent");
    }

    /**
     * @override
     * @param { Document } dom 
     */
    findChapterTitle(dom) {
        let title = dom.querySelector("h1.pt10") || dom.querySelector(".breadcrumb li.active");
        return title?.textContent?.trim() || null;
    }

    /**
     * @override
     * @param { Document } dom 
     */
    extractTitleImpl(dom) {
        let title = dom.querySelector(
            "meta[property='og:title'], meta[name='og:title'], meta[property='og:novel:book_name'], meta[name='og:novel:book_name']"
        )?.getAttribute("content")?.trim();
        if (!title) {
            title = dom.querySelector(".bookinfo h1.booktitle, h1.booktitle")?.textContent?.trim();
        }
        return title || null;
    }

    /**
     * @override
     * @param { Document } dom 
     */
    extractDescription(dom) {
        let ogDescription = dom.querySelector("meta[property='og:description'], meta[name='og:description']")
            ?.getAttribute("content")
            ?.replace(/<br\s*\/?>/gi, "\n")
            ?.replace(/<[^>]*>/g, "")
            ?.trim();
        if (ogDescription) {
            return ogDescription;
        }
        let bookIntro = dom.querySelector(".bookinfo .bookintro");
        if (bookIntro) {
            let text = bookIntro.textContent.trim();
            if (text) {
                return text;
            }
        }
        return "";
    }

    /**
     * @override
     * @param { Document } dom 
     */
    extractSubject(dom) {
        let category = dom.querySelector("meta[property='og:novel:category'], meta[name='og:novel:category']")
            ?.getAttribute("content")
            ?.trim();
        if (category) {
            return category;
        }
        let tagSpans = [...dom.querySelectorAll(".bookinfo .booktag span.blue")]
            .map(span => span.textContent.trim())
            .filter(text => text && !/^\d+字$/.test(text));
        if (tagSpans.length > 0) {
            return tagSpans[0];
        }
        return dom.querySelector(".breadcrumb li:nth-child(2) a")?.textContent?.trim() ?? "";
    }

    /**
     * @override
     * @param { Document } dom 
     */
    extractAuthor(dom) {
        let author = dom.querySelector(".bookinfo .booktag a[href*='author']")?.textContent?.trim();
        if (!author) {
            author = dom.querySelector("meta[property='og:novel:author'], meta[name='og:novel:author']")
                ?.getAttribute("content")
                ?.trim();
        }
        if (!author || author === "佚名") {
            return "Unknown";
        }
        return author;
    }

    /**
     * @override
     */
    extractLanguage() {
        return "zh";
    }

    /**
     * @override
     * @param { Document } dom 
     */
    findCoverImageUrl(dom) {
        if (!dom) {
            return null;
        }
        let baseUrl = util.isUrl(dom.baseURI) ? dom.baseURI : "https://uukanshu.cc/";
        let ogImage = dom.querySelector("meta[property='og:image'], meta[name='og:image']")
            ?.getAttribute("content")
            ?.trim();
        if (ogImage) {
            try {
                return new URL(ogImage, baseUrl).href;
            } catch {
                return ogImage;
            }
        }
        let img = dom.querySelector(".bookcover img, .bookintro img");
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

    convertRawDomToContent(webPage) {
        let content = super.convertRawDomToContent(webPage);
        let resolvedTitle = this.findChapterTitle(webPage.rawDom);
        if (resolvedTitle && webPage.title && webPage.title !== "[placeholder]"
            && this.normalizeTitleLoose(webPage.title) === this.normalizeTitleLoose(resolvedTitle)
            && resolvedTitle.replace(/\s+/g, "").length >= webPage.title.replace(/\s+/g, "").length) {
            webPage.title = resolvedTitle;
        }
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
            ".pubadx-slot, .txtad, .ad, .ads, ins"
        );
        super.removeUnwantedElementsFromContentElement(element);
        element.normalize();
        this.wrapBrSeparatedParagraphs(element);
        this.removeTextWatermarkJunk(element);
        this.cleanContentWhitespace(element);
        this.removeChapterEndJunk(element);
        this.cleanContentWhitespace(element);
        util.removeEmptyDivElements(element);
        this.removeDuplicateTitleParagraph(element);
    }

    wrapBrSeparatedParagraphs(element) {
        if (!element) {
            return;
        }
        let doc = element.ownerDocument;
        let newChildren = [];
        let buffer = [];

        const flushBuffer = () => {
            if (buffer.length === 0) {
                return;
            }
            let p = doc.createElement("p");
            for (let node of buffer) {
                p.appendChild(node);
            }
            buffer = [];
            if (p.querySelector("img, image, svg") != null || !util.isStringWhiteSpace(p.textContent)) {
                newChildren.push(p);
            }
        };

        for (let node of [...element.childNodes]) {
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
                flushBuffer();
                node.remove();
            } else if (node.nodeType === Node.ELEMENT_NODE && !util.isInlineElement(node)) {
                flushBuffer();
                if ((node.tagName === "P" || node.tagName === "DIV") && node.querySelector("br") != null) {
                    this.wrapBrSeparatedParagraphs(node);
                    newChildren.push(...node.childNodes);
                    node.remove();
                    continue;
                }
                newChildren.push(node);
            } else {
                buffer.push(node);
            }
        }
        flushBuffer();

        for (let child of newChildren) {
            element.appendChild(child);
        }
    }

    isKnownSiteBannerText(text) {
        let normalized = text
            .normalize("NFKC")
            .replace(/ᴛ/g, "t")
            .replace(/ᴋ/g, "k")
            .replace(/ᴡ/g, "w")
            .replace(/ꜱ/g, "s")
            .toLowerCase();
        return /(?:最新.{0,12}首[發发]|本[書书]首[發发]|[記记]住本[站網网]|[無无][錯错]章[節节]|[無无][亂乱]序|[無无][彈弹]窗|天才一秒[記记]住|uukanshu|uu看[書书]|69[書书]吧|69shuba|ttks?\.tw)/.test(normalized);
    }

    isStandaloneSiteBanner(text) {
        let normalized = text.normalize("NFKC").trim();
        if (!normalized || normalized.length > 80) {
            return false;
        }
        return /^(?:最新[小]?[說说]在.{0,20}首[發发][！!。.]?|(?:請|请)?[記记]住本[站網网](?:[網网]址|域名|地址)?(?:[：:.\s]|$).*|天才一秒[記记]住.*|(?:本[書书])?首[發发][於于]?[：:\s]*(?:uu|uukanshu|69).*|[無无][錯错]章[節节][將将]持[續续]在.*|本章未完[，,]?[請请][點点][擊击]下一[頁页].*)$/i.test(normalized)
            || /uukanshu\.cc/i.test(normalized);
    }

    isObfuscatedSiteDomain(text) {
        return /[6６⑥➅❻𝟨𝟔𝟞𝟼➏⑹⒍][9９⑨➈❾𝟫𝟗𝟡𝟿➒⑼⒐][^\s]{1,8}[.．][^\s]{2,4}/u.test(text)
            || this.isKnownSiteBannerText(text);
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
        const obfuscatedBannerRegex = /\S*[⊥┼╫╪╬│┃†‡※]\S*[⊥┼╫╪╬│┃†‡※]\S*/g;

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

        for (let textNode of textNodes) {
            let text = textNode.nodeValue;
            text = this.replaceWatermark(text, obfuscatedBannerRegex, args => {
                let stripped = args[0].replace(/[⊥┼╫╪╬│┃†‡※\u200B-\u200D\uFEFF]+/g, "");
                return this.isKnownSiteBannerText(stripped);
            });
            text = this.replaceWatermark(text, symEmojiPattern, args => isJunkPayload(args[2], args[3], args[4]));
            text = this.replaceWatermark(text, enclosedEmojiPairPattern, args => isJunkPayload(args[1], args[2], args[3]));
            text = this.replaceWatermark(text, emptyEmojiPairPattern);
            text = this.replaceWatermark(text, singleEmojiDomainPattern, args => this.isObfuscatedSiteDomain(args[1]));
            text = this.replaceWatermark(text, borderPattern, args => isBorderWatermark(args[1], args[2], args[3]));
            textNode.nodeValue = text;
        }

        for (let p of [...element.querySelectorAll("p")]) {
            if (p.querySelector("img, image, svg") != null) {
                continue;
            }
            let text = p.textContent.trim();
            if (!text) {
                continue;
            }
            let hasRepeatedObfuscation = (/[⊥┼╫╪╬│┃†‡※].*[⊥┼╫╪╬│┃†‡※]/.test(text)
                || /(?:[\u4e00-\u9fffA-Za-z0-9][⊥┼╫╪╬│┃†‡¤§※~*•·|_+=/-]+){3,}/.test(text));
            if (hasRepeatedObfuscation) {
                let stripped = text.replace(/[\s⊥┼╫╪╬│┃†‡¤§※~*•·|_+=/-]+/g, "");
                if (this.isKnownSiteBannerText(stripped)) {
                    p.remove();
                    continue;
                }
            }
            if (this.isStandaloneSiteBanner(text)) {
                p.remove();
            }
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
            if (/^[（([【]?\s*本章完[。！!~～.…]*\s*[）)\]】]?[。！!~～.…]*$/.test(text)) {
                p.remove();
                break;
            }
            if (/\s*[（([【]\s*本章完[。！!~～.…]*\s*[）)\]】][。！!~～.…]*\s*$/.test(text)) {
                let lastNode = p.lastChild;
                if (lastNode?.nodeType === Node.TEXT_NODE) {
                    lastNode.nodeValue = lastNode.nodeValue.replace(
                        /\s*[（([【]\s*本章完[。！!~～.…]*\s*[）)\]】][。！!~～.…]*\s*$/,
                        ""
                    );
                    if (util.isStringWhiteSpace(p.textContent)) {
                        p.remove();
                    }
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
            if (p.firstChild?.nodeType === Node.TEXT_NODE && /^[\s\u200B\uFEFF]/.test(p.firstChild.nodeValue)) {
                p.firstChild.nodeValue = p.firstChild.nodeValue.replace(/^[\s\u200B\uFEFF]+/, "");
                if (p.firstChild.nodeValue.length === 0) {
                    p.firstChild.remove();
                }
            }
            if (p.lastChild?.nodeType === Node.TEXT_NODE && /[\s\u200B\uFEFF]$/.test(p.lastChild.nodeValue)) {
                p.lastChild.nodeValue = p.lastChild.nodeValue.replace(/[\s\u200B\uFEFF]+$/, "");
                if (p.lastChild.nodeValue.length === 0) {
                    p.lastChild.remove();
                }
            }
            if (p.querySelector("img, image, svg") == null
                && util.isStringWhiteSpace(p.textContent.replace(/[\u200B\uFEFF]/g, ""))) {
                p.remove();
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

    normalizeTitleWhitespace(title) {
        return (title ?? "").normalize("NFKC").replace(/\s+/g, "").trim();
    }

    normalizeTitleLoose(title) {
        return (title ?? "").normalize("NFKC").replace(/[\s\p{P}\p{S}]+/gu, "").trim();
    }

    extractBookTitleFromChapterDom(dom) {
        let bookTitle = dom?.querySelector("ol.breadcrumb li a[href*='/book/'], p.pt10 a[href*='/book/']")
            ?.textContent?.trim();
        if (!bookTitle && this.state?.firstPageDom) {
            bookTitle = this.extractTitle(this.state.firstPageDom);
        }
        return bookTitle || "";
    }

    removeDuplicateTitleParagraph(element) {
        let paragraphs = [...element.querySelectorAll("p")];
        if (paragraphs.length <= 1) {
            return;
        }
        let titleElement = element.ownerDocument.querySelector("h1.pt10")
            || element.ownerDocument.querySelector(".breadcrumb li.active");
        let h1Title = titleElement?.textContent?.trim() ?? "";
        if (!h1Title) {
            return;
        }

        let firstP = paragraphs[0];
        if (firstP.querySelector("img, image, svg") != null) {
            return;
        }
        let firstText = firstP.textContent.trim();
        if (!firstText) {
            return;
        }

        if (this.normalizeTitleWhitespace(firstText) === this.normalizeTitleWhitespace(h1Title)) {
            firstP.remove();
            return;
        }

        let looseFirst = this.normalizeTitleLoose(firstText);
        let looseH1 = this.normalizeTitleLoose(h1Title);
        if (looseFirst.length > 0 && looseFirst === looseH1) {
            if (firstText.replace(/\s+/g, "").length >= h1Title.replace(/\s+/g, "").length) {
                titleElement.textContent = firstText;
            }
            firstP.remove();
            return;
        }

        let bookTitle = this.extractBookTitleFromChapterDom(element.ownerDocument);
        let looseBook = this.normalizeTitleLoose(bookTitle);
        if (looseBook.length > 0 && looseFirst.startsWith(looseBook)) {
            let remainder = looseFirst.slice(looseBook.length);
            if (/^第[0-9零〇一壹弌二貳贰弍两兩三參叁弎四肆五伍六陸七柒八捌九玖十拾廿卅百佰千仟萬万億亿]+[章话話回节節幕集]/.test(remainder)
                && firstText.length <= bookTitle.length + 40) {
                firstP.remove();
            }
        }
    }
}
