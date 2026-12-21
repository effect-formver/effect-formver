import { defineConfig } from "vitepress"

const repo = "https://github.com/effect-formver/effect-formver"
const base = "/effect-formver/"

export default defineConfig({
  title: "effect-formver",
  description: "Verify Effect workflows with TypeScript, audit a run or enforce call limits at runtime.",
  base,
  head: [
    ["link", { rel: "icon", href: base + "mark.svg" }],
    ["link", { rel: "describedby", type: "text/plain", href: base + "llms.txt" }],
  ],
  themeConfig: {
    logo: "/mark.svg",
    search: { provider: "local" },
    nav: [
      { text: "Guide", link: "/" },
      { text: "Lesson", link: "/lesson" },
      { text: "Reference", link: "/reference" },
      { text: "Examples", link: repo + "/tree/main/examples" },
    ],
    socialLinks: [{ icon: "github", link: repo }],
    sidebar: [
      {
        text: "Get started",
        items: [
          { text: "Two ways to verify", link: "/" },
          { text: "Build a safe checkout", link: "/lesson" },
          { text: "Run the examples", link: "/quickstart" },
        ],
      },
      {
        text: "Compile-time checks",
        items: [
          { text: "Workflow rules · V.verify", link: "/verify" },
          { text: "Call budgets · V.operation", link: "/operation" },
          { text: "Combine both checks", link: "/checkout" },
        ],
      },
      {
        text: "Workflows",
        items: [
          { text: "Transformations and cleanup", link: "/composition" },
          { text: "Decisions and parallel work", link: "/control-flow" },
          { text: "Audit or enforce a run", link: "/runtime" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "Rules and combinators", link: "/reference" },
          { text: "Inferred types and limits", link: "/inference" },
        ],
      },
    ],
  },
})
