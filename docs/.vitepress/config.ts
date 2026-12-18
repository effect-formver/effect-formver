import { defineConfig } from "vitepress"

const repo = "https://github.com/felixfong227/effect-formver"
const base = "/effect-formver/"

export default defineConfig({
  title: "effect-formver",
  description: "Check call counts and operation order in Effect workflows with TypeScript.",
  base,
  head: [["link", { rel: "icon", href: base + "mark.svg" }]],
  themeConfig: {
    logo: "/mark.svg",
    search: { provider: "local" },
    nav: [
      { text: "Guide", link: "/" },
      { text: "Reference", link: "/reference" },
      { text: "Examples", link: repo + "/tree/main/examples" },
    ],
    socialLinks: [{ icon: "github", link: repo }],
    sidebar: [
      {
        text: "Get started",
        items: [
          { text: "Two ways to verify", link: "/" },
          { text: "Run the examples", link: "/quickstart" },
        ],
      },
      {
        text: "Verification",
        items: [
          { text: "Workflow rules · V.verify", link: "/verify" },
          { text: "Call budgets · V.operation", link: "/operation" },
          { text: "Combine both checks", link: "/checkout" },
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
