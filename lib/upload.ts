export function uploadFile(
  url: string,
  file: File,
  mime: string,
  onProgress: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", mime);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error("Upload failed. Please try again."));
    request.onerror = () =>
      reject(
        new Error("Upload interrupted. Check your connection and try again."),
      );
    request.onabort = () => reject(new Error("Upload cancelled."));
    request.send(file);
  });
}
