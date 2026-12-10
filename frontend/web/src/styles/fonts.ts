// Self-hosted fonts (web_architecture section 2). Noto Sans SC is split by unicode-range, so the
// browser downloads only the subsets a page uses; its CSS alone is about 100 kB per weight, so only
// 400 is bundled (bold CJK is synthesised). T-W1.03 may load more weights for zh-CN only.
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/noto-sans-sc/400.css";
