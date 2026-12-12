# Changelog

## 0.1.0

### Minor Changes

- First release. Pure HTML-to-Markdown conversion for build-time agent twins: strips page chrome (header/nav/footer/aside, banner/navigation/contentinfo/complementary roles, script/style/noscript and skip links), emits YAML frontmatter from page metadata (title, description, image) and preserves JSON-LD blocks fenced at the end of the document. Returns `null` for empty shells and oversized source documents.
