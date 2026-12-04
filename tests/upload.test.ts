import { it, expect, vi } from "vitest";
import { uploadFile } from "../lib/upload";
it("reports actual upload bytes and rejects unsuccessful transfers", async () => {
  const request = {
    open: vi.fn(),
    setRequestHeader: vi.fn(),
    send: vi.fn(),
    upload: {} as {
      onprogress: (event: {
        lengthComputable: boolean;
        loaded: number;
        total: number;
      }) => void;
    },
    status: 200,
    onload: () => {},
  };
  vi.stubGlobal("XMLHttpRequest", function () {
    return request;
  });
  const progress = vi.fn();
  const file = new File(["book"], "book.epub");
  const success = uploadFile(
    "https://example.com/upload",
    file,
    "application/epub+zip",
    progress,
  );
  request.upload.onprogress({ lengthComputable: true, loaded: 4, total: 8 });
  expect(progress).toHaveBeenCalledWith(50);
  expect(request.send).toHaveBeenCalledWith(file);
  request.onload();
  await success;
  request.status = 503;
  const failure = uploadFile(
    "https://example.com/upload",
    file,
    "application/epub+zip",
    progress,
  );
  request.onload();
  await expect(failure).rejects.toThrow("Upload failed");
  vi.unstubAllGlobals();
});
