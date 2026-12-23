import {RequestError, type ContentBlock} from "@agentclientprotocol/sdk/unstable";
import type {InputModality} from "./app-server";
import type {UserInput} from "./app-server/v2";

function mediaType(block: ContentBlock): "image" | "audio" | null {
    if (block.type === "image" || block.type === "audio") return block.type;
    if (block.type !== "resource" || !("blob" in block.resource)) return null;
    const type = block.resource.mimeType?.trim().split("/", 1)[0]?.toLowerCase();
    if (type === "video") throw RequestError.invalidParams(undefined, "Codex does not support video input");
    return type === "image" || type === "audio" ? type : null;
}

export function assertModelInputSupported(prompt: ContentBlock[], modalities: InputModality[] | null): void {
    for (const block of prompt) {
        const type = mediaType(block);
        // Older model lists default to text and image. Audio requires an explicit capability.
        if (type && !(modalities ?? ["text", "image"]).includes(type)) {
            throw RequestError.invalidRequest(`The current model does not support ${type} input`);
        }
    }
}

function audioInput(mimeType: string, data: string): UserInput {
    const [rawMime = ""] = mimeType.split(";", 1);
    const mime = rawMime.trim().toLowerCase();
    if (!/^audio\/(wav|wave|x-wav|vnd\.wave|mpeg|mp3|mp4|m4a|x-m4a|webm|ogg)$/.test(mime)) {
        throw RequestError.invalidParams(undefined, "Expected WAV, MP3, M4A, WebM or Ogg audio");
    }
    const prefix = `data:${mime};base64,`;
    if (prefix.length + data.length > 50 * 1024 * 1024) {
        throw RequestError.invalidParams(undefined, "Audio data URL exceeds 50 MiB");
    }
    if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
        throw RequestError.invalidParams(undefined, "Expected base64 audio data");
    }
    return {type: "audio", url: prefix + data};
}

export function buildPromptItems(prompt: ContentBlock[]): UserInput[] {
    return prompt.map((block): UserInput => {
        switch (block.type) {
            case "text":
                return {type: "text", text: block.text, text_elements: []};
            case "audio":
                return audioInput(block.mimeType, block.data);
            case "image": {
                const url = isSupportedImageUrl(block.uri) ? block.uri : `data:${block.mimeType};base64,${block.data}`;
                return {type: "image", url};
            }
            case "resource_link":
                return {type: "text", text: formatUriAsLink(block.name, block.uri), text_elements: []};
            case "resource": {
                const resource = block.resource;
                const link = formatUriAsLink(null, resource.uri);
                if ("text" in resource) {
                    const context = `<context ref="${resource.uri}">\n${resource.text}\n</context>`;
                    return {type: "text", text: `${link}\n${context}`, text_elements: []};
                }
                const mimeType = resource.mimeType ?? "application/octet-stream";
                switch (mediaType(block)) {
                    case "audio": return audioInput(mimeType, resource.blob);
                    case "image": return {type: "image", url: `data:${mimeType};base64,${resource.blob}`};
                    case null: {
                        const context = `<context ref="${resource.uri}" mimeType="${mimeType}" encoding="base64">\n${resource.blob}\n</context>`;
                        return {type: "text", text: `${link}\n${context}`, text_elements: []};
                    }
                }
            }
        }
    });
}

export function inlineMedia(type: "audio" | "image", url: string): ContentBlock | null {
    const match = /^data:((audio|image)\/[\w.+-]+);base64,/i.exec(url);
    if (!match?.[1] || match[2]?.toLowerCase() !== type) return null;
    return {type, mimeType: match[1], data: url.slice(match[0].length)};
}

function isSupportedImageUrl(uri: string | null | undefined): uri is string {
    if (!uri) {
        return false;
    }
    try {
        const protocol = new URL(uri).protocol;
        return protocol === "http:" || protocol === "https:" || protocol === "data:";
    } catch {
        return false;
    }
}

export function formatUriAsLink(name: string | null | undefined, uri: string): string {
    if (name && name.length > 0) {
        return `[@${name}](${uri})`;
    }
    if (uri.startsWith("file://")) {
        const path = uri.replace("file://", "");
        const fileName = path.split("/").pop() ?? path;
        return `[@${fileName}](${uri})`;
    }
    return uri;
}
