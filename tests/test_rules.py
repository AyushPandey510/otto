"""Rule-based categorizer on realistic pages (offline: HTML is parsed, nothing is fetched)."""
import json

from linkvault import rules
from linkvault.classifier import HeuristicClassifier
from linkvault.fetcher import PageContent, extract


def page_from_html(url, html):
    p = extract(url, html)
    p.final_url = url
    return p


def doc(head="", body="", ld=None):
    ld_tag = f'<script type="application/ld+json">{json.dumps(ld)}</script>' if ld else ""
    return f"<html lang='en'><head>{head}{ld_tag}</head><body>{body}</body></html>"


def para(*sentences):
    return "<article>" + "".join(f"<p>{s}</p>" for s in sentences) + "</article>"


RECIPE = doc(
    head="<title>Crispy Masala Dosa</title><meta name='description' content='A crisp South Indian dosa "
         "filled with spiced potato masala, ready in 40 minutes.'>",
    body="<h1>Crispy Masala Dosa</h1>" + para(
        "Soak the rice and dal overnight, then grind the batter until smooth and let it ferment.",
        "Heat a cast iron pan, spread a ladle of batter thin and drizzle butter around the edges.",
        "Add 2 tbsp of potato masala, fold and serve hot with coconut chutney and sambar."),
    ld={"@context": "https://schema.org", "@type": "Recipe", "name": "Masala Dosa", "keywords": "dosa, breakfast"})


def test_recipe_page_on_unknown_site():
    p = page_from_html("https://grandmas-kitchen.example/2024/05/masala-dosa", RECIPE)
    v = rules.categorize(p)
    assert (v.category, v.content_type, v.confidence) == ("Food & Cooking", "recipe", "high")
    assert any("Recipe" in r for r in v.reasons)
    tags = rules.extract_tags(p, v.category)
    assert "dosa" in tags and "breakfast" in tags
    summary = rules.extract_summary(p, v.content_type)
    assert summary.startswith("A crisp South Indian dosa")


def test_product_page_from_og_type_and_url():
    html = doc(head="<title>Noise-cancelling headphones X200</title><meta property='og:type' content='product'>",
               body="<h1>X200 headphones</h1>" + para("Price: Rs 7,999. Add to cart for free delivery.",
                                                     "Specifications: 40 hour battery, Bluetooth 5.3, 1 year warranty."))
    v = rules.categorize(page_from_html("https://gadgetshop.example/products/x200", html))
    assert v.category == "Shopping & Products" and v.content_type == "product_page"


def test_known_news_site_and_finance_blog():
    news = PageContent(url="https://www.ndtv.com/india-news/parliament-session-live-updates-123",
                       title="Parliament session live updates: opposition walks out",
                       text="The minister said on Monday that the bill would be tabled. Opposition party leaders protested.")
    assert rules.categorize(news).category == "News & Current Affairs"

    fin = PageContent(url="https://someblog.example/why-index-funds",
                      title="Why I moved my SIP into index funds",
                      description="Lower expense ratios, less tracking error and a simple portfolio.",
                      text="Mutual funds with active management rarely beat the Nifty after fees. " * 3)
    v = rules.categorize(fin)
    assert v.category == "Finance & Money" and v.confidence in ("medium", "high")


def test_scholarly_pdf_and_github_and_video():
    paper = PageContent(url="https://arxiv.org/abs/1706.03762", title="Attention Is All You Need", scholarly=True,
                        text="Abstract. We propose a new network architecture, the Transformer.")
    v = rules.categorize(paper)
    assert v.category == "Science & Research" and v.content_type == "research_paper"

    repo = PageContent(url="https://github.com/tiangolo/fastapi", title="tiangolo/fastapi",
                       keywords=["python", "api", "framework"], schema_types=["SoftwareSourceCode"])
    v = rules.categorize(repo)
    assert (v.category, v.content_type) == ("Technology & Engineering", "code_repository")

    vid = PageContent(url="https://youtube.com/watch?v=abc", title="IPL 2026 final highlights | Cricket",
                      keywords=["cricket", "ipl"])
    v = rules.categorize(vid)
    assert (v.category, v.content_type) == ("Entertainment & Culture", "video")


def test_nothing_to_go_on_is_low_confidence():
    v = rules.categorize(PageContent(url="https://xyz.example/a1b2", fetch_error="HTTP 403"))
    assert v.confidence == "low" and v.category == "Learning & Reference"
    s = rules.extract_summary(PageContent(url="https://xyz.example/a1b2"), "other")
    assert "xyz.example" in s


def test_crowd_votes_tip_an_unknown_site():
    p = PageContent(url="https://quietblog.example/post/42", title="Some thoughts on Sunday",
                    text="I spent the weekend thinking about it.")
    assert rules.categorize(p).category != "Lifestyle & Home"
    votes = {"Lifestyle & Home": 4, "Food & Cooking": 1}
    v = rules.categorize(p, domain_prior=lambda site: votes if site == "quietblog.example" else None)
    assert v.category == "Lifestyle & Home"
    # Too few or split votes are ignored, and generic platforms never use them.
    assert rules.categorize(p, domain_prior=lambda s: {"Lifestyle & Home": 2}).category != "Lifestyle & Home"
    yt = PageContent(url="https://youtube.com/watch?v=1", title="Some thoughts")
    assert rules.categorize(yt, domain_prior=lambda s: votes).category != "Lifestyle & Home"


def test_site_key_and_generic_hosts():
    assert rules.site_key("en.wikipedia.org") == "wikipedia.org"
    assert rules.site_key("m.youtube.com") == "youtube.com"
    assert rules.site_key("blog.cloudflare.com") == "blog.cloudflare.com"
    assert rules.site_key("docs.example.com") == "docs.example.com"
    assert rules.is_generic("youtube.com") and rules.is_generic("someone.substack.com")
    assert not rules.is_generic("seriouseats.com")


def test_classifier_wraps_rules_and_extracted_signals():
    p = page_from_html("https://grandmas-kitchen.example/2024/05/masala-dosa", RECIPE)
    assert p.schema_types == ["Recipe"] and "dosa" in [k.lower() for k in p.keywords]
    assert p.headings == ["Crispy Masala Dosa"] and p.lang == "en"
    r = HeuristicClassifier(domain_prior=lambda s: None).classify(p)
    assert r.classifier == "rules-v2" and r.suggestions[0] == "Food & Cooking"
    assert r.insight.category == "Food & Cooking" and 1 <= len(r.insight.tags) <= 6
