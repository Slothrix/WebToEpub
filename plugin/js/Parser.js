/*
  Base class that all parsers build from.
*/
"use strict";

/**
 * For sites that have multiple chapters per web page, this can minimize HTTP calls
 */
class FetchCache { // eslint-disable-line no-unused-vars
    constructor() {
        this.path = null;
        this.dom = null;
    }

    async fetch(url) {
        if  (!this.inCache(url)) {
            this.dom = (await HttpClient.wrapFetch(url)).responseXML;
            this.path = new URL(url).pathname;
        }
        return this.dom.cloneNode(true);
    }

    inCache(url) {
        return (((new URL(url).pathname) === this.path) 
        && (this.dom !== null));
    }
}

/**
 * A Parser's state variables
*/
class ParserState {
    constructor() {
        this.webPages = new Map();
        this.chapterListUrl = null;
        this.tocIndexSnapshot = null;
    }

    setPagesToFetch(urls) {
        let nextPrevChapters = new Set();
        this.webPages = new Map();
        for (let i = 0; i < urls.length; ++i) {
            let page = urls[i];
            if (i < urls.length - 1) {
                nextPrevChapters.add(util.normalizeUrlForCompare(urls[i + 1].sourceUrl));
            }
            page.nextPrevChapters = nextPrevChapters;
            this.webPages.set(page.sourceUrl, page);
            nextPrevChapters = new Set();
            nextPrevChapters.add(util.normalizeUrlForCompare(page.sourceUrl));
        }
    }
}

class Parser {    
    constructor(imageCollector) {
        this.minimumThrottle = 500;
        this.maxSimultanousFetchSize = 1;
        this.state = new ParserState();
        this.imageCollector = imageCollector || new ImageCollector();
        this.userPreferences = null;
        this.tocPagination = "multi";
        this.tocOrder = "ascending";
        this.latestChapterListOrder = "ascending";
        this.tocIndexContext = null;
    }

    copyState(otherParser) {
        this.state = otherParser.state;
        this.imageCollector.copyState(otherParser.imageCollector);
        this.userPreferences = otherParser.userPreferences;
        this.tocIndexContext = otherParser.tocIndexContext;
    }

    setPagesToFetch(urls) {
        this.state.setPagesToFetch(urls);
    }

    getPagesToFetch() {
        return this.state.webPages;
    }
    
    //Use this option if the parser isn't sending the correct HTTP header
    isCustomError(response) {  // eslint-disable-line no-unused-vars
        return false;
    }

    setCustomErrorResponse(url, wrapOptions, checkedresponse) {
        //example
        let ret = {};
        ret.url = url;
        ret.wrapOptions = wrapOptions;
        ret.response = {};
        //URL that's get opened on 'Open URL for Captcha' click
        ret.response.url = checkedresponse.response.url;
        ret.response.status = 403;
        //How often should it be retried and with how much delay in between
        ret.response.retryDelay = [80,40,20,10,5];
        ret.errorMessage = "This is a custom error message that will be displayed should all retries fail";
        //return empty to throw error
        return {};
    }

    isNoContentToError403AndContentNull(response) {
        if (this.userPreferences.noContentToError403.value) {
            let content = this.findContent(response.responseXML);
            return (content == null);
        }
        else {
            return false;
        }
    }

    setNoContentToError403Response(url, wrapOptions, checkedresponse) {
        let ret = {};
        ret.url = url;
        ret.wrapOptions = wrapOptions;
        ret.response = {};
        ret.response.url = checkedresponse.response.url;
        ret.response.status = 403;
        return ret;
    }

    onUserPreferencesUpdate(userPreferences) {
        this.userPreferences = userPreferences;
        this.imageCollector.onUserPreferencesUpdate(userPreferences);
    }

    isWebPagePackable(webPage) {
        return ((webPage.isIncludeable)
         && ((webPage.rawDom != null) || (webPage.error != null)));
    }

    convertRawDomToContent(webPage) {
        let content = this.findContent(webPage.rawDom);
        this.customRawDomToContentStep(webPage, content);
        util.decodeCloudflareProtectedEmails(content);
        if (this.userPreferences.removeNextAndPreviousChapterHyperlinks.value) {
            this.removeNextAndPreviousChapterHyperlinks(webPage, content);
        }
        this.removeUnwantedElementsFromContentElement(content);
        this.replaceWpBlockSpacersWithHR(content);
        this.addTitleToContent(webPage, content);
        util.fixBlockTagsNestedInInlineTags(content);
        this.imageCollector.replaceImageTags(content);
        util.removeUnusedHeadingLevels(content);
        util.makeHyperlinksRelative(webPage.rawDom.baseURI, content);
        util.setStyleToDefault(content);
        util.prepForConvertToXhtml(content);
        util.removeEmptyAttributes(content);
        util.removeSpansWithNoAttributes(content);
        util.removeEmptyDivElements(content);
        util.removeTrailingWhiteSpace(content);
        if (util.isElementWhiteSpace(content)) {
            let errorMsg = UIText.Warning.warningNoVisibleContent(webPage.sourceUrl);
            ErrorLog.showErrorMessage(errorMsg);
        }
        return content;
    }

    addTitleToContent(webPage, content) {
        let title = this.findChapterTitle(webPage.rawDom, webPage);
        if (title != null) {
            if (title instanceof HTMLElement) {
                title = title.textContent;
            }
            if (webPage.title == "[placeholder]") {
                webPage.title = title.trim();
            }
            if (!this.titleAlreadyPresent(title, content)) {
                let titleElement = webPage.rawDom.createElement("h1");
                titleElement.appendChild(webPage.rawDom.createTextNode(title.trim()));
                content.insertBefore(titleElement, content.firstChild);
            }
        } else {
            if (webPage.title == "[placeholder]") {
                webPage.title = webPage.rawDom.title;
            }
        }
    }

    titleAlreadyPresent(title, content) {
        let existingTitle = content.querySelector("h1, h2, h3, h4, h5, h6");
        return (existingTitle != null)
            && (title.trim() === existingTitle.textContent.trim());
    }

    /**
     * Element with title of an individual chapter
     * Override when chapter title not in content element
    */
    findChapterTitle(dom) {   // eslint-disable-line no-unused-vars
        return null;
    }

    replaceWpBlockSpacersWithHR(content) {
        [...content.querySelectorAll("div.wp-block-spacer")].forEach(
            e => e.replaceWith(content.ownerDocument.createElement("hr"))
        );
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeScriptableElements(element);
        util.removeComments(element);
        util.removeElements(element.querySelectorAll("noscript, input, [aria-hidden=\"true\"]"));
        util.removeUnwantedWordpressElements(element);
        util.removeMicrosoftWordCrapElements(element);
        util.removeShareLinkElements(element);
        util.removeLeadingWhiteSpace(element);
    }

    customRawDomToContentStep(chapter, content) { // eslint-disable-line no-unused-vars
        // override for any custom processing
    }

    populateUI(dom) {
        let versionElement = document.getElementById("spanExtensionVersion");
        versionElement.textContent = `WebToEpub v${util.extensionVersion()}`;

        CoverImageUI.showCoverImageUrlInput(true);
        let coverUrl = this.findCoverImageUrl(dom);
        CoverImageUI.setCoverImageUrl(coverUrl);
        this.populateUIImpl();
    }

    populateUIImpl() {
        // default implementation is do nothing more
    }

    /**
     * Default implementation, take first image in content section
    */
    findCoverImageUrl(dom) {
        if (dom != null) {
            let content = this.findContent(dom);
            if (content != null) {
                let cover = content.querySelector("img");
                if (cover != null) {
                    return cover.src;
                }
            }
        }
        return null;
    }

    removeNextAndPreviousChapterHyperlinks(webPage, element) {
        let elementToRemove = (this.findParentNodeOfChapterLinkToRemoveAt != null) ?
            this.findParentNodeOfChapterLinkToRemoveAt.bind(this)
            : (element) => element;

        let chapterLinks = [...element.querySelectorAll("a")]
            .filter(link => webPage.nextPrevChapters.has(util.normalizeUrlForCompare(link.href)))
            .map(link => elementToRemove(link));
        util.removeElements(chapterLinks);
    }

    /**
    * default implementation turns each webPage into single epub item
    */
    webPageToEpubItems(webPage, epubItemIndex) {
        let content = this.convertRawDomToContent(webPage);
        let items = [];
        if (content != null) {
            items.push(new ChapterEpubItem(webPage, content, epubItemIndex));
        }
        return items;
    }

    makePlaceholderEpubItem(webPage, epubItemIndex) {
        let temp = Parser.makeEmptyDocForContent(webPage.sourceUrl);
        temp.content.textContent = UIText.Default.chapterPlaceholderMessage(webPage.sourceUrl, webPage.error);
        util.convertPreTagToPTags(temp.dom, temp.content);
        return [new ChapterEpubItem(webPage, temp.content, epubItemIndex)];
    }

    /**
    * default implementation
    */
    static extractTitleDefault(dom) {
        let title = dom.querySelector("meta[property='og:title']");
        return (title === null) ? dom.title : title.getAttribute("content");
    }

    extractTitleImpl(dom) {
        return Parser.extractTitleDefault(dom);
    }

    extractTitle(dom) {
        let title = this.extractTitleImpl(dom);
        if (title == null) {
            title = Parser.extractTitleDefault(dom);
        }
        if (title.textContent !== undefined) {
            title = title.textContent;
        }
        return title.trim();
    }

    /**
    * default implementation
    */
    extractAuthor(dom) {  // eslint-disable-line no-unused-vars
        return "<unknown>";
    }

    /**
    * default implementation, 
    * if not available, default to English
    */
    extractLanguage(dom) {
        // try jetpack tag
        let locale = dom.querySelector("meta[property='og:locale']");
        if (locale !== null) {
            return locale.getAttribute("content").substring(0, 2);
        }

        // try <html>'s lang attribute
        locale = dom.querySelector("html").getAttribute("lang") ?? "en";
        return locale.split("-")[0];
    }

    /**
    * default implementation, 
    * if not available, return ''
    */
    extractSubject(dom) {   // eslint-disable-line no-unused-vars
        return "";
    }

    extractDescription(dom) {
        let infoDiv = document.createElement("div");
        if (this.getInformationEpubItemChildNodes !== undefined)
        {
            this.populateInfoDiv(infoDiv, dom);
        }
        return infoDiv.textContent;
    }

    /**
    * default implementation, 
    * if not available, return ''
    */
    extractPublisher(dom) {
        // use site metadata when available
        let publisher = dom.querySelector("meta[property='og:site_name']");
        if (publisher?.content?.trim()) {
            return publisher.content;
        }

        // fall back to the original website's hostname
        try {
            let url = new URL(dom.baseURI);
            return (url.protocol === "http:" || url.protocol === "https:")
                ? url.hostname : "";
        } catch {
            return "";
        }
    }

    extractDatePublished(dom) {
        let published = dom.querySelector(
            "meta[property='article:published_time'], time[itemprop='datePublished']"
        );
        return published?.content ?? published?.dateTime ?? null;
    }

    /**
    * default implementation, Derived classes will override
    */
    extractSeriesInfo(dom, metaInfo) {  // eslint-disable-line no-unused-vars
    }

    async loadEpubMetaInfo(dom) {  // eslint-disable-line no-unused-vars
        return;
    }

    getEpubMetaInfo(dom, useFullTitle) {
        let metaInfo = new EpubMetaInfo();
        metaInfo.uuid = dom.baseURI;
        try {
            metaInfo.title = this.extractTitle(dom);
        }
        catch (err) {
            metaInfo.title = "";
        }
        try {
            metaInfo.author = this.extractAuthor(dom).trim();
        }
        catch (err) {
            metaInfo.author = "";
        }
        try {
            metaInfo.language = this.extractLanguage(dom);
        }
        catch (err) {
            metaInfo.language = "";
        }
        try {
            metaInfo.fileName = this.makeSaveAsFileNameWithoutExtension(metaInfo.title, useFullTitle);
        }
        catch (err) {
            metaInfo.fileName = "web.epub";
        }
        try {
            metaInfo.subject = this.extractSubject(dom);
        }
        catch (err) {
            metaInfo.subject = "";
        }
        try {
            metaInfo.description = this.extractDescription(dom);
        }
        catch (err) {
            metaInfo.description = "";
        }
        try {
            metaInfo.publisher = this.extractPublisher(dom);
        }
        catch (err) {
            metaInfo.publisher = "";
        }
        try {
            metaInfo.datePublished = this.extractDatePublished(dom);
        }
        catch (err) {
            metaInfo.datePublished = null;
        }
        this.extractSeriesInfo(dom, metaInfo);
        return metaInfo;
    }

    singleChapterStory(baseUrl, dom) {
        return [{
            sourceUrl: baseUrl,
            title: this.extractTitle(dom)
        }];
    }

    getBaseUrl(dom) {
        return Array.from(dom.getElementsByTagName("base"))[0].href;
    }

    makeSaveAsFileNameWithoutExtension(title, useFullTitle) {
        let maxFileNameLength = useFullTitle ? 512 : 20;
        let fileName = (title == null)  ? "web" : util.safeForFileName(title, maxFileNameLength);
        if (util.isStringWhiteSpace(fileName)) {
            // title is probably not English, so just use it as is
            fileName = title;
        }
        return fileName;
    }

    epubItemSupplier() {
        let epubItems = this.webPagesToEpubItems([...this.state.webPages.values()]);
        if (!epubItems._filenamesConfigured) {
            this.configureEpubItemsFilenames(epubItems);
        }
        this.fixupHyperlinksInEpubItems(epubItems);
        return new EpubItemSupplier(this, epubItems, this.imageCollector);
    }

    webPagesToEpubItems(webPages) {
        let epubItems = [];
        let index = 0;

        if (this.userPreferences.addInformationPage.value &&
            this.getInformationEpubItemChildNodes !== undefined) {
            let infoItem = this.makeInformationEpubItem(this.state.firstPageDom);
            infoItem.isInformationPage = true;
            epubItems.push(infoItem);
            ++index;
        }

        for (let webPage of webPages.filter(c => this.isWebPagePackable(c))) {
            let rawTitle = webPage.rawDom?.title ?? null;
            let newItems = (webPage.error == null)
                ? webPage.parser.webPageToEpubItems(webPage, index)
                : this.makePlaceholderEpubItem(webPage, index);
            for (let item of newItems) {
                if (item.sourceTitle == null && rawTitle != null) {
                    item.sourceTitle = rawTitle;
                }
            }
            epubItems = epubItems.concat(newItems);
            index += newItems.length;
            delete(webPage.rawDom);
        }
        this.configureEpubItemsFilenames(epubItems);
        return epubItems;
    }

    configureEpubItemsFilenames(epubItems) {
        let useStandardize = this.userPreferences?.standardizeFilenames?.value ?? false;
        let standardizeMode = this.userPreferences?.standardizeFilenamesMode?.value ?? "incremental";
        let useDynamicPadding = this.userPreferences?.dynamicPadding?.value ?? false;
        let chapterItems = epubItems.filter(item => !item.isInformationPage);
        let maxIndex = epubItems.reduce((max, item) => Math.max(max, item.index ?? 0), 0);
        let padWidth = useDynamicPadding
            ? util.paddingWidthForCount(Math.max(chapterItems.length, maxIndex))
            : 4;
        let chapterNumber = 1;
        for (let item of epubItems) {
            item.indexPadWidth = padWidth;
            item.standardizeFilename = useStandardize;
            item.standardizeFilenamesMode = standardizeMode;
            if (!item.isInformationPage) {
                item.chapterNumber = chapterNumber++;
                if (useStandardize && standardizeMode === "chapterAware") {
                    item.detectedChapterNumber = util.extractChapterNumberFromSources(
                        item.getHeaderTexts("h1"),
                        item.sourceTitle,
                        item.chapterTitle,
                        item.getHeaderTexts("h2")
                    );
                }
            }
        }
        Object.defineProperty(epubItems, "_filenamesConfigured", {
            value: true,
            configurable: true
        });
    }

    makeInformationEpubItem(dom) {
        let titleText = UIText.Default.informationPageTitle;
        let title = document.createElement("h1");
        title.appendChild(document.createTextNode(titleText));
        let div = document.createElement("div");
        let urlElement = document.createElement("p");
        let bold = document.createElement("b");
        bold.textContent = UIText.Default.tableOfContentsUrl;
        urlElement.appendChild(bold);
        let link = document.createElement("a");
        link.classList.add("webToEpub-table-of-content-url");
        link.href = this.state.chapterListUrl;
        link.textContent = this.state.chapterListUrl;
        urlElement.appendChild(link);
        div.appendChild(urlElement);
        let infoDiv = document.createElement("div");
        this.populateInfoDiv(infoDiv, dom);    
        let childNodes = [title, div, infoDiv];
        let chapter = {
            sourceUrl: this.state.chapterListUrl,
            title: titleText,
            newArch: null
        };
        let item = new ChapterEpubItem(chapter, {childNodes: childNodes}, 0);
        item.isInformationPage = true;
        return item;
    }

    populateInfoDiv(infoDiv, dom) {
        for (let n of this.getInformationEpubItemChildNodes(dom).filter(n => n != null)) {
            let clone = util.sanitizeNode(n);
            if (clone) {
                this.cleanInformationNode(clone);
            }
            if (clone != null) {
                infoDiv.appendChild(clone);
            }
        }
        // this "page" doesn't go through image collector, so strip images
        util.removeChildElementsMatchingSelector(infoDiv, "img");
    }

    cleanInformationNode(node) {     // eslint-disable-line no-unused-vars
        // do nothing, derived class overrides as required
    }

    isSinglePageToc() {
        return this.tocPagination === "single";
    }

    getTocIndexUrlStructure() {
        return null;
    }

    hasDualToc() {
        return (typeof this.getLatestChapterUrls === "function")
            && (typeof this.getChapterUrls === "function");
    }

    getTocOrder() {
        return (this.tocOrder === "descending") ? "descending" : "ascending";
    }

    getLatestChapterListOrder() {
        return (this.latestChapterListOrder === "descending") ? "descending" : "ascending";
    }

    isIncrementalTocIndexing() {
        return Boolean(this.tocIndexContext?.enabled)
            && (this.tocIndexContext.mode === "incremental");
    }

    hasAnyCachedChapter(chapters) {
        if (!this.isIncrementalTocIndexing() || !Array.isArray(chapters)) {
            return false;
        }
        let cachedSet = this.tocIndexContext.cachedChapterUrlSet;
        if ((cachedSet == null) || (cachedSet.size === 0)) {
            return false;
        }
        return chapters.some(
            ch => (ch != null)
                && (ch.sourceUrl != null)
                && cachedSet.has(util.normalizeUrlForCompare(ch.sourceUrl))
        );
    }

    recordTocIndexState(lastTocUrl, lastPageState) {
        if (this.tocIndexContext?.enabled) {
            if (lastTocUrl != null) {
                this.tocIndexContext.resultLastTocUrl = lastTocUrl;
            }
            if (lastPageState !== undefined) {
                this.tocIndexContext.resultLastPageState = lastPageState;
            }
        }
    }

    setTocIncrementalHandled(lastTocUrl, lastPageState) {
        if (this.tocIndexContext?.enabled) {
            this.tocIndexContext.didIncrementalFetch = true;
            this.recordTocIndexState(lastTocUrl, lastPageState);
        }
    }

    static serializeChaptersForIndex(chapters) {
        if (!Array.isArray(chapters)) {
            return [];
        }
        return chapters
            .filter(ch => (ch != null) && !util.isNullOrEmpty(ch.sourceUrl))
            .map(ch => {
                let entry = {
                    sourceUrl: ch.sourceUrl,
                    title: ch.title ?? ""
                };
                if (ch.newArc != null) {
                    entry.newArc = ch.newArc;
                }
                if (ch.isIncludeable === false) {
                    entry.isIncludeable = false;
                }
                return entry;
            });
    }

    static getUrlStructureTemplate(customStructure) {
        if (util.isNullOrEmpty(customStructure)) {
            return null;
        }
        let trimmed = customStructure.trim();
        return trimmed.includes("{id}") ? trimmed : (trimmed + "{id}");
    }

    static computeTocUrlStructure(chapters) {
        if (!Array.isArray(chapters) || (chapters.length === 0)) {
            return null;
        }
        let parsedEntries = [];
        let originCounts = new Map();
        for (let ch of chapters) {
            if ((ch == null) || !util.isUrl(ch.sourceUrl)) {
                continue;
            }
            try {
                let parsed = new URL(ch.sourceUrl);
                parsedEntries.push({ url: ch.sourceUrl, parsed: parsed });
                originCounts.set(parsed.origin, (originCounts.get(parsed.origin) || 0) + 1);
            } catch {
                // Ignore invalid URL
            }
        }
        if (parsedEntries.length === 0) {
            return null;
        }

        let targetOrigin = parsedEntries[0].parsed.origin;
        let maxCount = 0;
        for (let [origin, count] of originCounts.entries()) {
            if (count > maxCount) {
                maxCount = count;
                targetOrigin = origin;
            }
        }

        let matching = parsedEntries.filter(item => item.parsed.origin === targetOrigin);
        if (matching.length === 1) {
            let item = matching[0];
            let p = item.parsed;
            if (p.search && p.search.includes("=")) {
                let searchStart = item.url.indexOf("?");
                let eqIdx = item.url.lastIndexOf("=");
                if ((eqIdx > searchStart) && (eqIdx < item.url.length - 1)) {
                    return item.url.slice(0, eqIdx + 1) + "{id}";
                }
            }
            let cleanPath = ((p.pathname.length > 1) && p.pathname.endsWith("/"))
                ? p.pathname.slice(0, -1)
                : p.pathname;
            let slashIdx = cleanPath.lastIndexOf("/");
            let prefix = p.origin + cleanPath.slice(0, slashIdx + 1);
            return prefix + "{id}";
        }

        let urls = matching.map(item => item.url);
        let lcp = urls[0];
        for (let i = 1; i < urls.length; i++) {
            let cur = urls[i];
            let maxLen = Math.min(lcp.length, cur.length);
            let j = 0;
            while ((j < maxLen) && (lcp.charCodeAt(j) === cur.charCodeAt(j))) {
                j++;
            }
            lcp = lcp.slice(0, j);
            if (lcp.length <= targetOrigin.length) {
                break;
            }
        }

        if (lcp.length <= targetOrigin.length) {
            return targetOrigin + "/{id}";
        }

        let queryIdx = lcp.indexOf("?");
        let boundaryIdx = -1;
        if (queryIdx >= targetOrigin.length) {
            for (let sep of ["=", "&", "?", "/"]) {
                boundaryIdx = Math.max(boundaryIdx, lcp.lastIndexOf(sep));
            }
        } else {
            boundaryIdx = lcp.lastIndexOf("/");
        }

        if (boundaryIdx < targetOrigin.length) {
            return targetOrigin + "/{id}";
        }

        let prefix = lcp.slice(0, boundaryIdx + 1);
        while (urls.some(u => u.length <= prefix.length) && (boundaryIdx > targetOrigin.length)) {
            let prevBoundary = lcp.lastIndexOf("/", boundaryIdx - 1);
            if (prevBoundary < targetOrigin.length) {
                break;
            }
            boundaryIdx = prevBoundary;
            prefix = lcp.slice(0, boundaryIdx + 1);
        }

        return prefix + "{id}";
    }

    static compactChaptersForStorage(chapters, customUrlStructure = null) {
        if (!Array.isArray(chapters)) {
            return { urlStructure: null, chapters: [] };
        }
        let cleanList = Parser.serializeChaptersForIndex(chapters);
        let urlStructure = Parser.getUrlStructureTemplate(customUrlStructure)
            || Parser.computeTocUrlStructure(cleanList);

        let prefix = "";
        let suffix = "";
        let hasTemplate = false;
        if (urlStructure != null) {
            let placeholderIdx = urlStructure.indexOf("{id}");
            if (placeholderIdx !== -1) {
                prefix = urlStructure.slice(0, placeholderIdx);
                suffix = urlStructure.slice(placeholderIdx + 4);
                hasTemplate = prefix.length > 0;
            }
        }

        let compacted = cleanList.map(ch => {
            let id = ch.sourceUrl;
            if (hasTemplate
                && ch.sourceUrl.startsWith(prefix)
                && ((suffix === "") || ch.sourceUrl.endsWith(suffix))
                && (ch.sourceUrl.length > (prefix.length + suffix.length))) {
                let candidateId = ch.sourceUrl.slice(prefix.length, ch.sourceUrl.length - suffix.length);
                if (!/^https?:\/\//i.test(candidateId)) {
                    id = candidateId;
                }
            }
            let entry = {
                id: id,
                title: ch.title ?? ""
            };
            if (ch.newArc != null) {
                entry.newArc = ch.newArc;
            }
            if (ch.isIncludeable === false) {
                entry.isIncludeable = false;
            }
            return entry;
        });

        return {
            urlStructure: hasTemplate ? urlStructure : null,
            chapters: compacted
        };
    }

    static expandChaptersFromIndex(rawIndex) {
        if (Array.isArray(rawIndex)) {
            return rawIndex
                .filter(ch => (ch != null) && !util.isNullOrEmpty(ch.sourceUrl))
                .map(ch => Parser.cloneIndexedChapter(ch));
        }
        if ((rawIndex == null) || !Array.isArray(rawIndex.chapters)) {
            return [];
        }
        let urlStructure = rawIndex.urlStructure || rawIndex.urlBase || null;
        let prefix = "";
        let suffix = "";
        let hasTemplate = false;
        if (!util.isNullOrEmpty(urlStructure)) {
            let placeholderIdx = urlStructure.indexOf("{id}");
            if (placeholderIdx !== -1) {
                prefix = urlStructure.slice(0, placeholderIdx);
                suffix = urlStructure.slice(placeholderIdx + 4);
            } else {
                prefix = urlStructure;
            }
            hasTemplate = prefix.length > 0;
        }

        let result = [];
        for (let entry of rawIndex.chapters) {
            if (entry == null) {
                continue;
            }
            let sourceUrl = null;
            if (!util.isNullOrEmpty(entry.sourceUrl)) {
                sourceUrl = entry.sourceUrl;
            } else if (!util.isNullOrEmpty(entry.id)) {
                sourceUrl = (!hasTemplate || /^https?:\/\//i.test(entry.id))
                    ? entry.id
                    : (prefix + entry.id + suffix);
            }
            if (util.isNullOrEmpty(sourceUrl)) {
                continue;
            }
            let item = {
                sourceUrl: sourceUrl,
                title: entry.title ?? "",
                newArc: entry.newArc ?? null
            };
            if (entry.isIncludeable === false) {
                item.isIncludeable = false;
            }
            result.push(item);
        }
        return result;
    }

    static cloneIndexedChapter(chapter) {
        let copy = {
            sourceUrl: chapter.sourceUrl,
            title: chapter.title ?? "",
            newArc: chapter.newArc ?? null
        };
        if (chapter.isIncludeable === false) {
            copy.isIncludeable = false;
        }
        return copy;
    }

    resolveIncrementalChapters(fetchedChapters) {
        if (!this.isIncrementalTocIndexing() || !this.tocIndexContext.didIncrementalFetch) {
            return fetchedChapters;
        }
        return this.mergeIncrementalChapters(this.tocIndexContext.cachedChapters, fetchedChapters);
    }

    mergeIncrementalChapters(cachedChapters, fetchedChapters) {
        let result = [];
        let byNormalizedUrl = new Map();

        let addChapter = (ch, fromCache) => {
            if ((ch == null) || util.isNullOrEmpty(ch.sourceUrl)) {
                return;
            }
            let key = util.normalizeUrlForCompare(ch.sourceUrl);
            let existing = byNormalizedUrl.get(key);
            if (existing != null) {
                if (!fromCache) {
                    if (!util.isNullOrEmpty(ch.title)) {
                        existing.title = ch.title;
                    }
                    if (ch.newArc != null) {
                        existing.newArc = ch.newArc;
                    }
                    if (ch.isIncludeable === false) {
                        existing.isIncludeable = false;
                    } else if (existing.isIncludeable === false) {
                        delete existing.isIncludeable;
                    }
                }
                return;
            }
            let item = fromCache ? Parser.cloneIndexedChapter(ch) : ch;
            byNormalizedUrl.set(key, item);
            result.push(item);
        };

        if (Array.isArray(cachedChapters)) {
            for (let ch of cachedChapters) {
                addChapter(ch, true);
            }
        }
        if (Array.isArray(fetchedChapters)) {
            for (let ch of fetchedChapters) {
                addChapter(ch, false);
            }
        }
        return result;
    }

    mergeLatestAndAllChapters(allChapters, latestChapters) {
        let baseList = Array.isArray(allChapters) ? [...allChapters] : [];
        if (!Array.isArray(latestChapters) || (latestChapters.length === 0)) {
            return baseList;
        }

        let orderedLatest = (this.getLatestChapterListOrder() === "descending")
            ? [...latestChapters].reverse()
            : [...latestChapters];

        let dedupedLatest = [];
        let seenLatest = new Set();
        for (let ch of orderedLatest) {
            if ((ch == null) || util.isNullOrEmpty(ch.sourceUrl)) {
                continue;
            }
            let key = util.normalizeUrlForCompare(ch.sourceUrl);
            if (!seenLatest.has(key)) {
                seenLatest.add(key);
                dedupedLatest.push(ch);
            }
        }

        let indexByUrl = new Map();
        let rebuildIndex = () => {
            indexByUrl.clear();
            for (let i = 0; i < baseList.length; i++) {
                let ch = baseList[i];
                if ((ch != null) && !util.isNullOrEmpty(ch.sourceUrl)) {
                    let key = util.normalizeUrlForCompare(ch.sourceUrl);
                    if (!indexByUrl.has(key)) {
                        indexByUrl.set(key, i);
                    }
                }
            }
        };
        rebuildIndex();

        let lastMatchedIndex = null;
        for (let i = 0; i < dedupedLatest.length; i++) {
            let candidate = dedupedLatest[i];
            let key = util.normalizeUrlForCompare(candidate.sourceUrl);
            if (indexByUrl.has(key)) {
                lastMatchedIndex = indexByUrl.get(key);
                continue;
            }

            let nextMatchedIndex = null;
            for (let j = i + 1; j < dedupedLatest.length; j++) {
                let nextKey = util.normalizeUrlForCompare(dedupedLatest[j].sourceUrl);
                if (indexByUrl.has(nextKey)) {
                    let foundIdx = indexByUrl.get(nextKey);
                    if ((lastMatchedIndex == null) || (foundIdx >= lastMatchedIndex)) {
                        nextMatchedIndex = foundIdx;
                        break;
                    }
                }
            }

            let insertAt;
            if (nextMatchedIndex != null) {
                insertAt = nextMatchedIndex;
            } else if (lastMatchedIndex != null) {
                insertAt = lastMatchedIndex + 1;
            } else {
                insertAt = baseList.length;
            }
            baseList.splice(insertAt, 0, candidate);
            rebuildIndex();
            lastMatchedIndex = insertAt;
        }
        return baseList;
    }

    // called when plugin has obtained the first web page
    async onLoadFirstPage(url, firstPageDom, libraryContext = null) {
        this.state.firstPageDom = firstPageDom;
        this.state.chapterListUrl = url;
        this.state.tocIndexSnapshot = null;
        let chapterUrlsUI = new ChapterUrlsUI(this);
        this.userPreferences.setReadingListCheckbox(url);

        let isLibraryLoad = Boolean(libraryContext?.isLibraryAction && (libraryContext?.libId != null));
        let singlePageToc = this.isSinglePageToc();
        let tocIndexingEnabled = Boolean(this.userPreferences?.tocUrlIndexing?.value) && !singlePageToc;
        let existingIndex = null;

        try {
            let sourceChaptersPromise = this.userPreferences.readingList.prefetchSourceChapters(url);
            if (isLibraryLoad && singlePageToc && (typeof Library !== "undefined")) {
                await Library.LibClearTocIndex(libraryContext.libId);
            }
            if (isLibraryLoad && tocIndexingEnabled && (typeof Library !== "undefined")) {
                existingIndex = await Library.LibGetTocIndex(libraryContext.libId);
            }

            let intervalDays = parseInt(this.userPreferences?.tocReindexIntervalDays?.value ?? "15", 10);
            let hasCachedIndex = (existingIndex != null)
                && Array.isArray(existingIndex.chapters)
                && (existingIndex.chapters.length > 0)
                && ((existingIndex.lastTocUrl != null) || (existingIndex.lastPageState != null));
            let isExpired = (intervalDays > 0)
                && ((existingIndex?.indexTime == null)
                    || ((Date.now() - existingIndex.indexTime) >= (intervalDays * 24 * 60 * 60 * 1000)));
            let shouldFullReindex = !isLibraryLoad
                || !hasCachedIndex
                || Boolean(libraryContext?.forceFullReindex)
                || isExpired;

            this.tocIndexContext = tocIndexingEnabled
                ? {
                    enabled: true,
                    mode: shouldFullReindex ? "full" : "incremental",
                    cachedChapters: hasCachedIndex ? existingIndex.chapters : [],
                    cachedChapterUrlSet: new Set(
                        (hasCachedIndex ? existingIndex.chapters : [])
                            .filter(ch => (ch != null) && !util.isNullOrEmpty(ch.sourceUrl))
                            .map(ch => util.normalizeUrlForCompare(ch.sourceUrl))
                    ),
                    lastTocUrl: hasCachedIndex ? existingIndex.lastTocUrl : null,
                    lastPageState: hasCachedIndex ? existingIndex.lastPageState : null,
                    resultLastTocUrl: null,
                    resultLastPageState: null,
                    didIncrementalFetch: false
                }
                : {
                    enabled: false,
                    mode: "full",
                    cachedChapters: [],
                    cachedChapterUrlSet: new Set(),
                    lastTocUrl: null,
                    lastPageState: null,
                    resultLastTocUrl: null,
                    resultLastPageState: null,
                    didIncrementalFetch: false
                };

            let chapters;
            if (this.hasDualToc()) {
                if (isLibraryLoad) {
                    let latestChapters = await this.getLatestChapterUrls(firstPageDom, chapterUrlsUI);
                    let fullTocChapters = await this.getChapterUrls(firstPageDom, chapterUrlsUI);
                    fullTocChapters = this.resolveIncrementalChapters(fullTocChapters);
                    chapters = this.mergeLatestAndAllChapters(fullTocChapters, latestChapters);
                } else {
                    let allChapters = await this.getChapterUrls(firstPageDom, chapterUrlsUI);
                    let latestChapters = await this.getLatestChapterUrls(firstPageDom, chapterUrlsUI);
                    chapters = this.mergeLatestAndAllChapters(allChapters, latestChapters);
                }
            } else {
                chapters = await this.getChapterUrls(firstPageDom, chapterUrlsUI);
                chapters = this.resolveIncrementalChapters(chapters);
            }

            if (this.userPreferences.chaptersPageInChapterList.value) {
                chapters = this.addFirstPageUrlToWebPages(url, firstPageDom, chapters);
            }
            chapters = this.cleanWebPageUrls(chapters);
            chapters?.forEach(chapter => chapter.title = chapter.title?.trim());

            if (tocIndexingEnabled) {
                let snapshot = {
                    mode: this.tocIndexContext.mode,
                    chapters: Parser.serializeChaptersForIndex(chapters),
                    urlStructure: this.getTocIndexUrlStructure(chapters, url)
                        || Parser.computeTocUrlStructure(chapters),
                    lastTocUrl: this.tocIndexContext.resultLastTocUrl
                        || this.tocIndexContext.lastTocUrl
                        || url,
                    lastPageState: this.tocIndexContext.resultLastPageState
                        || this.tocIndexContext.lastPageState
                        || null,
                    indexTime: (this.tocIndexContext.mode === "full")
                        ? Date.now()
                        : (existingIndex?.indexTime ?? null)
                };
                this.state.tocIndexSnapshot = snapshot;

                if (isLibraryLoad && (typeof Library !== "undefined")) {
                    await Library.LibSaveTocIndex(libraryContext.libId, snapshot, url);
                }
            }

            await this.userPreferences.readingList.deselectOldChapters(url, chapters, sourceChaptersPromise);
            chapterUrlsUI.populateChapterUrlsTable(chapters);
            if (0 < chapters.length) {
                if (chapters[0].sourceUrl === url) {
                    chapters[0].rawDom = firstPageDom;
                    this.updateLoadState(chapters[0]);
                }
                ProgressBar.setValue(0);
            }
            this.state.setPagesToFetch(chapters);
            chapterUrlsUI.connectButtonHandlers();
        } catch (err) {
            ErrorLog.showErrorMessage(err);
        } finally {
            this.tocIndexContext = null;
        }
    }

    cleanWebPageUrls(webPages) {
        let foundUrls = new Set();
        let isUnique = function(webPage) {
            let unique = !foundUrls.has(webPage.sourceUrl);
            if (unique) {
                foundUrls.add(webPage.sourceUrl);
            }
            return unique;
        };

        return webPages
            .map(this.fixupImgurGalleryUrl)
            .filter(p => util.isUrl(p.sourceUrl))
            .filter(isUnique);
    }

    fixupImgurGalleryUrl(webPage) {
        webPage.sourceUrl = Imgur.fixupImgurGalleryUrl(webPage.sourceUrl);
        return webPage;
    }

    addFirstPageUrlToWebPages(url, firstPageDom, webPages) {
        let present = webPages.find(e => e.sourceUrl === url);
        if (present)
        {
            return webPages;
        } else {
            return [{
                sourceUrl:  url,
                title: this.extractTitle(firstPageDom)
            }].concat(webPages);
        }
    }

    onFetchChaptersClicked() {
        if (0 == this.state.webPages.size) {
            ErrorLog.showErrorMessage(UIText.Error.noChaptersFoundAndFetchClicked);
        } else {
            this.fetchWebPages();
        }
    }

    fetchContent() {
        return this.fetchWebPages();
    }

    setUiToShowLoadingProgress(length) {
        main.getPackEpubButton().disabled = true;
        ProgressBar.setMax(length + 1);
        ProgressBar.setValue(1);
    }

    async fetchWebPages() {
        let pagesToFetch = [...this.state.webPages.values()].filter(c => c.isIncludeable);
        if (pagesToFetch.length === 0) {
            return Promise.reject(new Error("No chapters found."));
        }

        this.setUiToShowLoadingProgress(pagesToFetch.length);

        this.imageCollector.reset();
        this.imageCollector.setCoverImageUrl(CoverImageUI.getCoverImageUrl());

        await this.addParsersToPages(pagesToFetch);
        let index = 0;
        try
        {
            let group = this.groupPagesToFetch(pagesToFetch, index);
            while (0 < group.length) {
                await Promise.all(group.map(async (webPage) => this.fetchWebPageContent(webPage)));
                index += group.length;
                group = this.groupPagesToFetch(pagesToFetch, index);
                if (util.getSleepController().signal.aborted) {
                    break;
                }
            }
        }
        catch (err)
        {
            ErrorLog.log(err);
        }
    }

    async addParsersToPages(pagesToFetch) {
        parserFactory.addParsersToPages(this, pagesToFetch);
    }

    groupPagesToFetch(webPages, index) {
        return webPages.slice(index, index + this.maxSimultanousFetchSize);
    }

    async fetchWebPageContent(webPage) {
        ChapterUrlsUI.showDownloadState(webPage.row, ChapterUrlsUI.DOWNLOAD_STATE_SLEEPING);
        await this.rateLimitDelay();
        ChapterUrlsUI.showDownloadState(webPage.row, ChapterUrlsUI.DOWNLOAD_STATE_DOWNLOADING);
        let pageParser = webPage.parser;
        try {
            let webPageDom = await pageParser.fetchChapter(webPage.sourceUrl);
            delete webPage.error;
            webPage.rawDom = webPageDom;
            pageParser.preprocessRawDom(webPageDom);
            pageParser.removeUnusedElementsToReduceMemoryConsumption(webPageDom);
            let content = pageParser.findContent(webPage.rawDom);
            if (content == null) {
                if (this.userPreferences.noContentToError403.value) {
                    let errorMsg = UIText.Warning.warningNoContentTo403ErrorResponse(new URL(webPage.sourceUrl).hostname);
                    throw new Error(errorMsg);
                }
                else {
                    let errorMsg = UIText.Error.errorContentNotFound(webPage.sourceUrl);
                    throw new Error(errorMsg);
                }
            }
            return pageParser.fetchImagesUsedInDocument(content, webPage);
        } catch (error) {
            if (this.userPreferences.skipChaptersThatFailFetch.value) {
                ErrorLog.log(error);
                webPage.error = error;
            } else {
                webPage.isIncludeable = false;
                throw error;
            }
        }
    }

    async fetchImagesUsedInDocument(content, webPage) {
        let revisedContent = await this.imageCollector.preprocessImageTags(content, webPage.sourceUrl);
        this.imageCollector.findImagesUsedInDocument(revisedContent);
        await this.imageCollector.fetchImages(() => { }, webPage.sourceUrl);
        this.updateLoadState(webPage);
    }

    /**
    * default implementation
    * derived classes override if need to do something to fetched DOM before
    * normal processing steps
    */
    preprocessRawDom(webPageDom) { // eslint-disable-line no-unused-vars
    }

    removeUnusedElementsToReduceMemoryConsumption(webPageDom) {
        util.removeElements(webPageDom.querySelectorAll("select, iframe"));
    }

    // Hook if need to chase hyperlinks in page to get all chapter content
    async fetchChapter(url) {
        if (this.userPreferences.noContentToError403.value) {
            let options = { parser: this };
            return (await HttpClient.wrapFetch(url, options)).responseXML;
        }
        else {
            return (await HttpClient.wrapFetch(url)).responseXML;
        }
    }

    updateReadingList() {
        this.userPreferences.readingList.update(
            this.state.chapterListUrl,
            [...this.state.webPages.values()]
        );
    }

    updateLoadState(webPage) {
        ChapterUrlsUI.showDownloadState(webPage.row, ChapterUrlsUI.DOWNLOAD_STATE_LOADED);
        ProgressBar.updateValue(1);
    }

    // Hook point, when need to do something when "Pack EPUB" pressed
    onStartCollecting() {
    }    

    fixupHyperlinksInEpubItems(epubItems) {
        let targets = this.sourceUrlToEpubItemUrl(epubItems);
        for (let item of epubItems) {
            for (let link of item.getHyperlinks().filter(this.isUnresolvedHyperlink).filter(link => !link.classList.contains("webToEpub-table-of-content-url"))) {
                if (!this.hyperlinkToEpubItemUrl(link, targets)) {
                    this.makeHyperlinkAbsolute(link);
                }
            }
        }
    }

    sourceUrlToEpubItemUrl(epubItems) {
        let targets = new Map();
        for (let item of epubItems) {
            let key = util.normalizeUrlForCompare(item.sourceUrl);
            
            // Some source URLs may generate multiple epub items.
            // In that case, want FIRST epub item
            if (!targets.has(key)) {
                targets.set(key, util.makeRelative(item.getZipHref()));
            }
        }
        return targets;
    }

    isUnresolvedHyperlink(link) {
        let href = link.getAttribute("href");
        if (href == null) {
            return false;
        }
        return !href.startsWith("#") &&
            !href.startsWith("../Text/");
    }

    hyperlinkToEpubItemUrl(link, targets) {
        let key = util.normalizeUrlForCompare(link.href);
        let targetInEpub = targets.has(key);
        if (targetInEpub) {
            link.href = targets.get(key) + link.hash;
        }
        return targetInEpub;
    }

    makeHyperlinkAbsolute(link) {
        if (link.href !== link.getAttribute("href")) {
            link.href = link.href;       // eslint-disable-line no-self-assign
        }
    }

    disabled() {
        return null;
    }

    tagAuthorNotes(elements) {
        for (let e of elements) {
            e.classList.add("webToEpub-author-note");
        }
    }

    tagAuthorNotesBySelector(element, selector) {
        let notes = element.querySelectorAll(selector);
        if (this.userPreferences.removeAuthorNotes.value) {
            util.removeElements(notes);
        } else {
            this.tagAuthorNotes(notes);
        }
    }

    static makeEmptyDocForContent(baseUrl) {
        let dom = document.implementation.createHTMLDocument("");
        if (baseUrl != null) {
            util.setBaseTag(baseUrl, dom);        
        }
        let content = dom.createElement("div");
        content.className = Parser.WEB_TO_EPUB_CLASS_NAME;
        dom.body.appendChild(content);
        return {
            dom: dom,
            content: content 
        };
    }

    static findConstructedContent(dom) {
        return dom.querySelector("div." + Parser.WEB_TO_EPUB_CLASS_NAME);
    }

    static addTextToChapterContent(newDoc, contentText) {
        let lines = contentText
            .replace(/\r/g, "\n")
            .replace(/\n\n/g, "\n")
            .split("\n")
            .filter(s => !util.isNullOrEmpty(s));
        for (let line of lines) {
            let pnode = newDoc.dom.createElement("p");
            pnode.textContent = line;
            newDoc.content.appendChild(pnode);
        }
    }

    async getChapterUrlsFromMultipleTocPages(dom, extractPartialChapterList, getUrlsOfTocPages, chapterUrlsUI)  {
        let chapters = extractPartialChapterList(dom);
        let urlsOfTocPages = getUrlsOfTocPages(dom);
        return await this.getChaptersFromAllTocPages(chapters, extractPartialChapterList, urlsOfTocPages, chapterUrlsUI);
    }

    getRateLimit()
    {
        let temp = parseInt(this.userPreferences?.manualDelayPerChapter?.value);
        let manualDelayPerChapterValue = (!isNaN(temp)) ? temp : this.minimumThrottle;
        if (!this.userPreferences.overrideMinimumDelay.value)
        {
            return Math.max(this.minimumThrottle, manualDelayPerChapterValue);
        }
        return manualDelayPerChapterValue;
    }

    async rateLimitDelay() {
        let manualDelayPerChapterValue = this.getRateLimit();
        await util.sleep(manualDelayPerChapterValue);
    }

    async getChaptersFromAllTocPages(chapters, extractPartialChapterList, urlsOfTocPages, chapterUrlsUI, wrapOptions) {
        if (this.isIncrementalTocIndexing()) {
            let direction = this.getTocOrder();
            if (urlsOfTocPages.length === 0) {
                this.setTocIncrementalHandled(
                    this.state.chapterListUrl || this.tocIndexContext.lastTocUrl,
                    { type: "urlList", direction: direction, totalPages: 1 }
                );
                return chapters;
            }
            if (direction === "descending") {
                if (this.hasAnyCachedChapter(chapters)) {
                    this.setTocIncrementalHandled(
                        this.tocIndexContext.lastTocUrl || this.state.chapterListUrl,
                        { type: "urlList", direction: "descending", totalPages: urlsOfTocPages.length + 1 }
                    );
                    return chapters;
                }
                if (0 < chapters.length) {
                    chapterUrlsUI?.showTocProgress(chapters);
                }
                for (let url of urlsOfTocPages) {
                    await this.rateLimitDelay();
                    let newDom = (await HttpClient.wrapFetch(url, wrapOptions)).responseXML;
                    let partialList = extractPartialChapterList(newDom);
                    chapterUrlsUI?.showTocProgress(partialList);
                    chapters = chapters.concat(partialList);
                    if (this.hasAnyCachedChapter(partialList)) {
                        break;
                    }
                }
                this.setTocIncrementalHandled(
                    this.tocIndexContext.lastTocUrl || this.state.chapterListUrl,
                    { type: "urlList", direction: "descending", totalPages: urlsOfTocPages.length + 1 }
                );
                return chapters;
            }

            let lastTocUrl = this.tocIndexContext.lastTocUrl;
            let normalizedLast = lastTocUrl ? util.normalizeUrlForCompare(lastTocUrl) : null;
            let normalizedFirst = this.state.chapterListUrl
                ? util.normalizeUrlForCompare(this.state.chapterListUrl)
                : null;
            let resumeIndex = normalizedLast
                ? urlsOfTocPages.findIndex(u => util.normalizeUrlForCompare(u) === normalizedLast)
                : -1;
            let isFirstPageLast = (normalizedLast != null) && (normalizedLast === normalizedFirst);

            if ((resumeIndex >= 0) || isFirstPageLast) {
                let urlsToFetch = (resumeIndex >= 0) ? urlsOfTocPages.slice(resumeIndex) : urlsOfTocPages;
                let fetched = [];
                if (isFirstPageLast && (0 < chapters.length)) {
                    chapterUrlsUI?.showTocProgress(chapters);
                }
                for (let url of urlsToFetch) {
                    await this.rateLimitDelay();
                    let newDom = (await HttpClient.wrapFetch(url, wrapOptions)).responseXML;
                    let partialList = extractPartialChapterList(newDom);
                    chapterUrlsUI?.showTocProgress(partialList);
                    fetched = fetched.concat(partialList);
                }
                let finalUrl = (urlsToFetch.length > 0)
                    ? urlsToFetch[urlsToFetch.length - 1]
                    : (this.state.chapterListUrl || null);
                this.setTocIncrementalHandled(
                    finalUrl,
                    { type: "urlList", direction: "ascending", totalPages: urlsOfTocPages.length + 1 }
                );
                return (resumeIndex > 0) ? fetched : chapters.concat(fetched);
            }
        }

        if ((0 < chapters.length) && (0 < urlsOfTocPages.length)) {
            chapterUrlsUI?.showTocProgress(chapters);
        }
        for (let url of urlsOfTocPages) {
            await this.rateLimitDelay();
            let newDom = (await HttpClient.wrapFetch(url, wrapOptions)).responseXML;
            let partialList = extractPartialChapterList(newDom);
            chapterUrlsUI?.showTocProgress(partialList);
            chapters = chapters.concat(partialList);
        }
        if (this.tocIndexContext?.enabled) {
            let finalUrl = (urlsOfTocPages.length > 0)
                ? urlsOfTocPages[urlsOfTocPages.length - 1]
                : (this.state.chapterListUrl || null);
            this.recordTocIndexState(
                finalUrl,
                { type: "urlList", direction: this.getTocOrder(), totalPages: urlsOfTocPages.length + 1 }
            );
        }
        return chapters;
    }

    buildWalkSeedChapters(partialList) {
        let cached = this.tocIndexContext?.cachedChapters || [];
        if (cached.length === 0) {
            return [...partialList];
        }
        let partialSet = new Set(
            partialList
                .filter(ch => (ch != null) && !util.isNullOrEmpty(ch.sourceUrl))
                .map(ch => util.normalizeUrlForCompare(ch.sourceUrl))
        );
        let overlapCount = 0;
        for (let ch of cached) {
            if ((ch != null)
                && !util.isNullOrEmpty(ch.sourceUrl)
                && partialSet.has(util.normalizeUrlForCompare(ch.sourceUrl))) {
                overlapCount++;
            }
        }
        let prefixLen = Math.max(0, cached.length - overlapCount);
        return cached.slice(0, prefixLen).concat(partialList);
    }

    async walkTocPagesIncremental(dom, chaptersFromDom, nextTocPageUrl, chapterUrlsUI) {
        let direction = this.getTocOrder();
        let firstUrl = this.state.chapterListUrl || dom.baseURI || "";
        let firstUrlNorm = firstUrl ? util.normalizeUrlForCompare(firstUrl) : "";

        if (direction === "descending") {
            let chapters = chaptersFromDom(dom);
            let tocUrls = firstUrl ? [firstUrl] : [];
            let visitedSet = new Set(firstUrlNorm ? [firstUrlNorm] : []);
            if (!this.hasAnyCachedChapter(chapters)) {
                let url = nextTocPageUrl(dom, chapters, chapters);
                if (url != null) {
                    chapterUrlsUI?.showTocProgress(chapters);
                }
                while ((url != null) && !visitedSet.has(util.normalizeUrlForCompare(url))) {
                    visitedSet.add(util.normalizeUrlForCompare(url));
                    tocUrls.push(url);
                    await this.rateLimitDelay();
                    dom = (await HttpClient.wrapFetch(url)).responseXML;
                    let partialList = chaptersFromDom(dom);
                    chapterUrlsUI?.showTocProgress(partialList);
                    chapters = chapters.concat(partialList);
                    if (this.hasAnyCachedChapter(partialList)) {
                        break;
                    }
                    url = nextTocPageUrl(dom, chapters, partialList);
                }
            }
            this.setTocIncrementalHandled(
                this.tocIndexContext.lastTocUrl || tocUrls[tocUrls.length - 1] || null,
                {
                    type: "walk",
                    direction: "descending",
                    tocUrls: this.tocIndexContext.lastPageState?.tocUrls || tocUrls
                }
            );
            return chapters;
        }

        let lastTocUrl = this.tocIndexContext.lastTocUrl;
        let prevTocUrls = this.tocIndexContext.lastPageState?.tocUrls || [];
        let lastUrlNorm = lastTocUrl ? util.normalizeUrlForCompare(lastTocUrl) : null;

        if ((lastTocUrl != null) && (lastUrlNorm !== firstUrlNorm)) {
            await this.rateLimitDelay();
            let lastDom = (await HttpClient.wrapFetch(lastTocUrl)).responseXML;
            let partialList = chaptersFromDom(lastDom);
            let seedChapters = this.buildWalkSeedChapters(partialList);
            let prevEarlierSet = new Set(
                prevTocUrls
                    .slice(0, -1)
                    .filter(Boolean)
                    .map(u => util.normalizeUrlForCompare(u))
            );
            let nextUrl = nextTocPageUrl(lastDom, seedChapters, partialList);

            if ((nextUrl == null) || !prevEarlierSet.has(util.normalizeUrlForCompare(nextUrl))) {
                chapterUrlsUI?.showTocProgress(partialList);
                let chapters = [...partialList];
                let runningSeed = seedChapters;
                let newVisitedSet = new Set([lastUrlNorm]);
                let updatedTocUrls = (prevTocUrls.length > 0) ? [...prevTocUrls] : [lastTocUrl];
                let url = nextUrl;

                while ((url != null)
                    && !newVisitedSet.has(util.normalizeUrlForCompare(url))
                    && !prevEarlierSet.has(util.normalizeUrlForCompare(url))) {
                    newVisitedSet.add(util.normalizeUrlForCompare(url));
                    updatedTocUrls.push(url);
                    await this.rateLimitDelay();
                    let nextDom = (await HttpClient.wrapFetch(url)).responseXML;
                    let nextPartial = chaptersFromDom(nextDom);
                    chapterUrlsUI?.showTocProgress(nextPartial);
                    chapters = chapters.concat(nextPartial);
                    runningSeed = runningSeed.concat(nextPartial);
                    url = nextTocPageUrl(nextDom, runningSeed, nextPartial);
                }
                this.setTocIncrementalHandled(
                    updatedTocUrls[updatedTocUrls.length - 1],
                    { type: "walk", direction: "ascending", tocUrls: updatedTocUrls }
                );
                return chapters;
            }
        }

        let chapters = chaptersFromDom(dom);
        let tocUrls = firstUrl ? [firstUrl] : [];
        let visitedSet = new Set(firstUrlNorm ? [firstUrlNorm] : []);
        let url = nextTocPageUrl(dom, chapters, chapters);
        if (url != null) {
            chapterUrlsUI?.showTocProgress(chapters);
        }
        while ((url != null) && !visitedSet.has(util.normalizeUrlForCompare(url))) {
            visitedSet.add(util.normalizeUrlForCompare(url));
            tocUrls.push(url);
            await this.rateLimitDelay();
            dom = (await HttpClient.wrapFetch(url)).responseXML;
            let partialList = chaptersFromDom(dom);
            chapterUrlsUI?.showTocProgress(partialList);
            chapters = chapters.concat(partialList);
            url = nextTocPageUrl(dom, chapters, partialList);
        }
        this.setTocIncrementalHandled(
            tocUrls[tocUrls.length - 1] || null,
            { type: "walk", direction: "ascending", tocUrls: tocUrls }
        );
        return chapters;
    }

    async walkTocPages(dom, chaptersFromDom, nextTocPageUrl, chapterUrlsUI) {
        if (this.isIncrementalTocIndexing()) {
            return await this.walkTocPagesIncremental(dom, chaptersFromDom, nextTocPageUrl, chapterUrlsUI);
        }
        let chapters = chaptersFromDom(dom);
        let firstUrl = this.state.chapterListUrl || dom.baseURI || "";
        let tocUrls = firstUrl ? [firstUrl] : [];
        let visitedSet = new Set(tocUrls.map(u => util.normalizeUrlForCompare(u)));
        let url = nextTocPageUrl(dom, chapters, chapters);
        if (url != null) {
            chapterUrlsUI?.showTocProgress(chapters);
        }
        while ((url != null) && !visitedSet.has(util.normalizeUrlForCompare(url))) {
            visitedSet.add(util.normalizeUrlForCompare(url));
            tocUrls.push(url);
            await this.rateLimitDelay();
            dom = (await HttpClient.wrapFetch(url)).responseXML;
            let partialList = chaptersFromDom(dom);
            chapterUrlsUI?.showTocProgress(partialList);
            chapters = chapters.concat(partialList);
            url = nextTocPageUrl(dom, chapters, partialList);
        }
        if (this.tocIndexContext?.enabled) {
            this.recordTocIndexState(
                tocUrls[tocUrls.length - 1] || null,
                { type: "walk", direction: this.getTocOrder(), tocUrls: tocUrls }
            );
        }
        return chapters;
    }

    moveFootnotes(dom, content, footnotes) {
        if (0 < footnotes.length) {
            let list = dom.createElement("ol");
            for (let f of footnotes) {
                let item = dom.createElement("li");
                f.removeAttribute("style");
                item.appendChild(f);
                list.appendChild(item);
            }
            let header = dom.createElement("h2");
            header.appendChild(dom.createTextNode("Footnotes"));
            content.appendChild(header);
            content.appendChild(list);
        }
    }

    async walkPagesOfChapter(url, moreChapterTextUrl) {
        let dom = (await HttpClient.wrapFetch(url)).responseXML;
        let count = 2;
        let nextUrl = moreChapterTextUrl(dom, url, count);
        let oldContent = this.findContent(dom);
        while (nextUrl != null) {
            await this.rateLimitDelay();
            let nextDom = (await HttpClient.wrapFetch(nextUrl)).responseXML;
            let newContent = this.findContent(nextDom);
            nextUrl = moreChapterTextUrl(nextDom, url, ++count);
            oldContent.appendChild(dom.createElement("br"));
            util.moveChildElements(newContent, oldContent);
        }
        return dom;
    }    
}

Parser.WEB_TO_EPUB_CLASS_NAME = "webToEpubContent";
