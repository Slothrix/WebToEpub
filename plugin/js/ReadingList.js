
"use strict";

/** Track EPUB chapters that have been previously downloaded 
 * Note, as local storage is limited to 5 Megabytes, 
 * and some stories can have  * 4k or more chapters, 
 * Can't hold all URLs.  So just record last chapter for each story.
*/
class ReadingList {
    constructor() {
        this.epubs = new Map();
    }

    addEpub(url) {
        let oldUrl = this.epubs.get(url);
        if (oldUrl == null) {
            this.epubs.set(url, "");
        }
    }

    deleteEpub(url) {
        this.epubs.delete(url);
    }

    tryDeleteEpubAndSave(url) {
        if (this.getEpub(url)) {
            this.deleteEpub(url);
            this.writeToLocalStorage();
            return true;
        }
        return false;
    }

    setEpub(url, chapterURL) {
        this.epubs.set(url, chapterURL);
        this.writeToLocalStorage();
    }

    getEpub(url) {
        return this.epubs.get(url);
    }

    static normalizeChapterUrl(url) {
        if (url == null) {
            return null;
        }
        let trimmed = url.trim();
        let hashIndex = trimmed.indexOf("#");
        let base = hashIndex === -1 ? trimmed : trimmed.substring(0, hashIndex);
        let hash = hashIndex === -1 ? "" : trimmed.substring(hashIndex);
        base = base.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        return base + hash;
    }

    findStoredLastUrl(url) {
        let oldUrl = this.epubs.get(url);
        if (oldUrl != null) {
            return oldUrl;
        }
        let normalizedTarget = ReadingList.normalizeChapterUrl(url);
        for (let [storedTocUrl, storedLastUrl] of this.epubs) {
            if (ReadingList.normalizeChapterUrl(storedTocUrl) === normalizedTarget) {
                return storedLastUrl;
            }
        }
        return null;
    }

    prefetchSourceChapters(url) {
        if (typeof Library === "undefined") {
            return null;
        }
        let oldUrl = this.findStoredLastUrl(url);
        if (!util.isNullOrEmpty(oldUrl)) {
            return null;
        }
        return Library.LibGetSourceChapterList(url).catch(() => null);
    }

    async deselectOldChapters(url, chapterList, prefetchedSourceChaptersPromise = null) {
        if (chapterList == null || chapterList.length === 0) {
            return;
        }
        let markChaptersThroughIndex = (lastDownloadedIndex) => {
            for (let j = 0; j <= lastDownloadedIndex; ++j) {
                chapterList[j].isIncludeable = false;
                chapterList[j].previousDownload = true;
            }
        };

        let oldUrl = this.findStoredLastUrl(url);

        if (!util.isNullOrEmpty(oldUrl)) {
            for (let i = 0; i < chapterList.length; ++i) {
                if (oldUrl === chapterList[i].sourceUrl) {
                    markChaptersThroughIndex(i);
                    return;
                }
            }
            let normalizedOldUrl = ReadingList.normalizeChapterUrl(oldUrl);
            for (let i = 0; i < chapterList.length; ++i) {
                if (ReadingList.normalizeChapterUrl(chapterList[i].sourceUrl) === normalizedOldUrl) {
                    markChaptersThroughIndex(i);
                    return;
                }
            }
        }

        if (typeof Library === "undefined") {
            return;
        }
        let sourceChapterList = await (prefetchedSourceChaptersPromise || Library.LibGetSourceChapterList(url));
        if (sourceChapterList == null || sourceChapterList.length === 0) {
            return;
        }

        let exactSourceSet = new Set(sourceChapterList);
        for (let i = chapterList.length - 1; i >= 0; --i) {
            if (exactSourceSet.has(chapterList[i].sourceUrl)) {
                markChaptersThroughIndex(i);
                return;
            }
        }

        let normalizedSourceSet = new Set(
            sourceChapterList
                .map(src => ReadingList.normalizeChapterUrl(src))
                .filter(src => !util.isNullOrEmpty(src))
        );
        for (let i = chapterList.length - 1; i >= 0; --i) {
            if (normalizedSourceSet.has(ReadingList.normalizeChapterUrl(chapterList[i].sourceUrl))) {
                markChaptersThroughIndex(i);
                return;
            }
        }
    }

    update(url, chapterList) {
        let oldUrl = this.epubs.get(url);
        let chapterListIsIncludeable = [...chapterList].filter(a => a.isIncludeable);
        if (oldUrl != null) {
            let progressBarValue = ProgressBar.getUiElement()?.value;
            if (progressBarValue) {
                let finished = progressBarValue - 1;
                for (let i = 0; i < finished; i++) {
                    this.epubs.set(url, chapterListIsIncludeable[i].sourceUrl);
                }
            } else {
                for (let c of chapterListIsIncludeable) {
                    this.epubs.set(url, c.sourceUrl);
                }
            }
            if (oldUrl !== this.epubs.get(url)) {
                this.writeToLocalStorage();
            }
        }
    }

    static replacer(key, value) {
        switch (key) {
            case "epubs":
                return [...value].map(v => ({ toc: v[0], lastUrl: v[1] }));
            default:
                return value;
        }
    }

    static reviver(key, value) {
        switch (key) {
            case "epubs":
                return new Map([...value].map(ReadingList.reviveEpub));
            case "history": {
                return value[value.length - 1];
            }
            default:
                return value;
        }
    }

    static reviveEpub(packedEpub) {
        return (packedEpub.history == null)
            ? [packedEpub.toc, packedEpub.lastUrl]
            : [packedEpub.toc, packedEpub.history];
    }

    toJson() {
        return JSON.stringify(this, ReadingList.replacer);
    }

    static fromJson(json) {
        let rl = new ReadingList();
        rl.epubs = JSON.parse(json, ReadingList.reviver).epubs;
        return rl;
    }

    readFromLocalStorage() {
        let config = window.localStorage.getItem(ReadingList.storageName);
        if (config != null) {
            this.epubs = ReadingList.fromJson(config).epubs;
        }
    }

    writeToLocalStorage() {
        window.localStorage.setItem(ReadingList.storageName, this.toJson());
    }

    onReadingListCheckboxClicked(checked, url) {
        if (checked) {
            this.addEpub(url);
        } else {
            this.deleteEpub(url);
        }
        this.writeToLocalStorage();
    }

    showReadingList(table) {
        util.removeChildElementsMatchingSelector(table, "tr");
        for (let e of this.epubs.keys()) {
            let row = document.createElement("tr");
            table.appendChild(row);
            let link = document.createElement("a");
            link.href = e;
            link.textContent = e;
            this.appendColumnToRow(row, link);
            let button = document.createElement("button");
            button.textContent = UIText.Common.remove;
            this.appendColumnToRow(row, button);
        }
    }

    appendColumnToRow(row, element) {
        let col = document.createElement("td");
        col.appendChild(element);
        row.appendChild(col);
    }

    onClickRemove(evt) {
        if (evt.target.tagName === "BUTTON") {
            let row = evt.target.parentElement.parentElement;
            this.deleteEpub(row.querySelector("a").href);
            this.showReadingList(evt.currentTarget);
            this.writeToLocalStorage();
        }
    }
}
ReadingList.storageName = "ReadingList";
