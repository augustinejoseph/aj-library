import "./load-config.mjs";
const origins = [
  ...new Set(
    ["http://localhost:3004", process.env.APP_URL]
      .filter(Boolean)
      .map((value) => new URL(value).origin),
  ),
];
console.log(
  JSON.stringify(
    [
      {
        AllowedOrigins: origins,
        AllowedMethods: ["GET", "HEAD", "PUT"],
        AllowedHeaders: ["Content-Type", "Range"],
        ExposeHeaders: [
          "ETag",
          "Content-Length",
          "Content-Range",
          "Accept-Ranges",
        ],
        MaxAgeSeconds: 1800,
      },
    ],
    null,
    2,
  ),
);
