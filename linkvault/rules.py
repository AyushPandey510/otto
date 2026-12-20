"""Rule-based categorizer: no AI, no network, no cost.

Every signal adds points to one or more categories:

1. Known sites (``SITES``): a site that is mostly about one topic (allrecipes.com -> Food).
2. Crowd votes: when several users moved links from one site to the same category, that
   becomes a prior for everyone (``domain_prior`` callback, see learning.py).
3. Page type from schema.org JSON-LD and og:type (Recipe, Product, NewsArticle, ...).
4. URL path words (/recipes/, /docs/, /markets/ ...).
5. Weighted keyword lexicons over title, description, page keywords, sections, headings and body.

The best category wins; the gap to the runner-up decides the confidence, and the top three are
kept as suggestions so the apps can ask the user ("Is this Food & Cooking?").
Tags and the two-sentence summary are extractive (taken from the page, never invented).
"""
from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from .taxonomy import CATEGORIES

TECH, SCI, BIZ, FIN = "Technology & Engineering", "Science & Research", "Business & Career", "Finance & Money"
NEWS, HEALTH, FOOD, TRAVEL = "News & Current Affairs", "Health & Fitness", "Food & Cooking", "Travel & Places"
SHOP, LEARN, ENT, LIFE = "Shopping & Products", "Learning & Reference", "Entertainment & Culture", "Lifestyle & Home"
assert set(CATEGORIES) == {TECH, SCI, BIZ, FIN, NEWS, HEALTH, FOOD, TRAVEL, SHOP, LEARN, ENT, LIFE}

# ---------------------------------------------------------------- known sites
# host -> (category or None, content type or None, points). Category None = multi-topic platform:
# it says what kind of page it is, not what it is about. Subdomains match their parent.

_S = {
    TECH: ("github.com gitlab.com bitbucket.org stackoverflow.com stackexchange.com serverfault.com superuser.com "
           "dev.to hashnode.com hackernoon.com news.ycombinator.com lobste.rs infoq.com thenewstack.io "
           "techcrunch.com theverge.com arstechnica.com wired.com engadget.com zdnet.com anandtech.com "
           "tomshardware.com 9to5mac.com 9to5google.com androidpolice.com xda-developers.com "
           "developer.mozilla.org docs.python.org pypi.org npmjs.com crates.io pkg.go.dev go.dev "
           "kubernetes.io docker.com hub.docker.com aws.amazon.com cloud.google.com learn.microsoft.com "
           "huggingface.co openai.com anthropic.com claude.ai docs.anthropic.com platform.claude.com "
           "freecodecamp.org geeksforgeeks.org w3schools.com leetcode.com hackerrank.com codepen.io "
           "vercel.com netlify.com cloudflare.com blog.cloudflare.com martinfowler.com "
           "highscalability.com css-tricks.com smashingmagazine.com digitalocean.com jetbrains.com "
           "readthedocs.io readthedocs.org gitbook.io kaggle.com"),
    SCI: ("arxiv.org biorxiv.org medrxiv.org nature.com science.org sciencedirect.com springer.com "
          "link.springer.com pnas.org cell.com plos.org journals.plos.org nasa.gov esa.int "
          "scientificamerican.com newscientist.com quantamagazine.org phys.org sciencedaily.com "
          "researchgate.net semanticscholar.org scholar.google.com ncbi.nlm.nih.gov pubmed.ncbi.nlm.nih.gov "
          "ieeexplore.ieee.org dl.acm.org jstor.org openreview.net paperswithcode.com"),
    BIZ: ("hbr.org inc.com fastcompany.com entrepreneur.com forbes.com businessinsider.com "
          "producthunt.com ycombinator.com paulgraham.com firstround.com a16z.com stratechery.com "
          "glassdoor.com indeed.com naukri.com angel.co wellfound.com lennysnewsletter.com "
          "mckinsey.com yourstory.com inc42.com"),
    FIN: ("bloomberg.com ft.com wsj.com marketwatch.com investopedia.com morningstar.com "
          "finance.yahoo.com seekingalpha.com fool.com nerdwallet.com bankrate.com coindesk.com "
          "cointelegraph.com moneycontrol.com economictimes.indiatimes.com livemint.com "
          "business-standard.com zerodha.com zerodha.net varsity.zerodha.com groww.in valueresearchonline.com "
          "tradingview.com screener.in tickertape.in"),
    NEWS: ("nytimes.com washingtonpost.com theguardian.com bbc.com bbc.co.uk cnn.com reuters.com apnews.com "
           "aljazeera.com npr.org politico.com axios.com thehill.com time.com economist.com "
           "ndtv.com thehindu.com indianexpress.com timesofindia.indiatimes.com hindustantimes.com "
           "indiatoday.in news18.com scroll.in theprint.in thewire.in news.google.com"),
    HEALTH: ("webmd.com mayoclinic.org healthline.com nih.gov who.int cdc.gov nhs.uk medlineplus.gov "
             "clevelandclinic.org health.harvard.edu examine.com psychologytoday.com verywellhealth.com "
             "verywellfit.com menshealth.com womenshealthmag.com strava.com myfitnesspal.com "
             "bodybuilding.com practo.com 1mg.com"),
    FOOD: ("allrecipes.com seriouseats.com bonappetit.com epicurious.com foodnetwork.com food52.com "
           "budgetbytes.com thekitchn.com bbcgoodfood.com tasty.co delish.com simplyrecipes.com "
           "cookinglight.com smittenkitchen.com kingarthurbaking.com hebbarskitchen.com "
           "vegrecipesofindia.com archanaskitchen.com zomato.com swiggy.com opentable.com yelp.com "
           "cooking.nytimes.com"),
    TRAVEL: ("tripadvisor.com lonelyplanet.com booking.com airbnb.com expedia.com kayak.com "
             "skyscanner.com skyscanner.net wikivoyage.org atlasobscura.com cntraveler.com "
             "travelandleisure.com nomadicmatt.com makemytrip.com goibibo.com cleartrip.com irctc.co.in "
             "agoda.com hostelworld.com rome2rio.com"),
    SHOP: ("amazon.com amazon.in amazon.co.uk flipkart.com myntra.com ebay.com etsy.com walmart.com "
           "target.com bestbuy.com aliexpress.com ikea.com meesho.com nykaa.com ajio.com "
           "croma.com reliancedigital.in wirecutter.com rtings.com camelcamelcamel.com "
           "slickdeals.net"),
    LEARN: ("wikipedia.org britannica.com coursera.org edx.org udemy.com khanacademy.org "
            "duolingo.com skillshare.com masterclass.com ted.com wikihow.com merriam-webster.com "
            "dictionary.com thesaurus.com quizlet.com brilliant.org nptel.ac.in swayam.gov.in "
            "openstax.org ocw.mit.edu"),
    ENT: ("imdb.com rottentomatoes.com letterboxd.com netflix.com primevideo.com hotstar.com "
          "jiocinema.com spotify.com open.spotify.com music.apple.com soundcloud.com bandcamp.com "
          "genius.com pitchfork.com goodreads.com twitch.tv store.steampowered.com ign.com "
          "polygon.com kotaku.com gamespot.com espn.com espncricinfo.com cricbuzz.com "
          "nba.com fifa.com bookmyshow.com myanimelist.net crunchyroll.com"),
    LIFE: ("pinterest.com houzz.com apartmenttherapy.com thespruce.com bhg.com vogue.com gq.com "
           "elle.com instructables.com babycenter.com whattoexpect.com zillow.com nobroker.in "
           "99acres.com magicbricks.com urbancompany.com"),
}
SITES: dict[str, tuple[str | None, str | None, float]] = {}
for _cat, _hosts in _S.items():
    for _h in _hosts.split():
        SITES[_h] = (_cat, None, 6.0)
# Content-type hints and multi-topic platforms.
SITES.update({
    "github.com": (TECH, "code_repository", 6.0), "gitlab.com": (TECH, "code_repository", 6.0),
    "bitbucket.org": (TECH, "code_repository", 6.0),
    "stackoverflow.com": (TECH, "discussion_thread", 7.0), "news.ycombinator.com": (TECH, "discussion_thread", 4.0),
    "arxiv.org": (SCI, "research_paper", 4.0), "biorxiv.org": (SCI, "research_paper", 5.0),
    "openreview.net": (SCI, "research_paper", 3.0), "paperswithcode.com": (SCI, "research_paper", 3.0),
    "wikipedia.org": (LEARN, "reference_entry", 3.0), "britannica.com": (LEARN, "reference_entry", 4.0),
    "wikivoyage.org": (TRAVEL, "reference_entry", 6.0),
    "developer.mozilla.org": (TECH, "documentation", 6.0), "docs.python.org": (TECH, "documentation", 6.0),
    "readthedocs.io": (TECH, "documentation", 6.0), "learn.microsoft.com": (TECH, "documentation", 5.0),
    "amazon.com": (SHOP, "product_page", 5.0), "amazon.in": (SHOP, "product_page", 5.0),
    "flipkart.com": (SHOP, "product_page", 6.0), "etsy.com": (SHOP, "product_page", 6.0),
    "imdb.com": (ENT, "reference_entry", 6.0), "goodreads.com": (ENT, "reference_entry", 6.0),
    "youtube.com": (None, "video", 0.0), "vimeo.com": (None, "video", 0.0), "tiktok.com": (None, "video", 0.0),
    "twitch.tv": (ENT, "video", 5.0), "ted.com": (LEARN, "video", 4.0),
    "reddit.com": (None, "discussion_thread", 0.0), "quora.com": (None, "discussion_thread", 0.0),
    "x.com": (None, "discussion_thread", 0.0), "twitter.com": (None, "discussion_thread", 0.0),
    "medium.com": (None, "article", 0.0), "substack.com": (None, "article", 0.0),
    "linkedin.com": (BIZ, None, 1.5), "facebook.com": (None, None, 0.0), "instagram.com": (None, None, 0.0),
    "notion.so": (None, None, 0.0), "docs.google.com": (None, None, 0.0), "drive.google.com": (None, None, 0.0),
    "apps.apple.com": (None, "tool_or_app", 0.0), "play.google.com": (None, "tool_or_app", 0.0),
    "chromewebstore.google.com": (TECH, "tool_or_app", 2.0),
    "coursera.org": (LEARN, "homepage", 6.0), "udemy.com": (LEARN, "homepage", 6.0),
    "spotify.com": (ENT, None, 6.0), "open.spotify.com": (ENT, None, 6.0),
})
# Platforms whose pages span every topic: a user's correction there teaches nothing about the site.
GENERIC_HOSTS = {h for h, (c, _, _) in SITES.items() if c is None} | {
    "github.com", "news.ycombinator.com", "linkedin.com", "wikipedia.org", "amazon.com", "amazon.in",
    "flipkart.com", "google.com", "bit.ly", "t.co", "lnkd.in", "archive.org", "web.archive.org"}


def host_of(url: str) -> str:
    host = (urlsplit(url).hostname or "").lower().rstrip(".")
    return host[4:] if host.startswith("www.") else host


def site_key(host: str) -> str:
    """The key a site is known by: the longest SITES entry it falls under, else the host itself
    minus common mobile/language prefixes (m.youtube.com -> youtube.com, en.wikipedia.org -> wikipedia.org)."""
    parts = host.split(".")
    for i in range(len(parts) - 1):
        cand = ".".join(parts[i:])
        if cand in SITES:
            return cand
    if len(parts) > 2 and (parts[0] in {"m", "mobile", "amp", "en", "old", "np"} or len(parts[0]) == 2):
        return ".".join(parts[1:])
    return host


def is_generic(host: str) -> bool:
    key = site_key(host)
    return key in GENERIC_HOSTS or any(key.endswith("." + g) for g in ("substack.com", "medium.com",
                                                                        "blogspot.com", "wordpress.com"))


# ---------------------------------------------------------------- keyword lexicons
# Comma-separated terms; "term:2" counts double. Phrases are fine. Matched on word boundaries.

_LEX_SRC = {
    TECH: """software:2, programming:2, programmer, developer:2, developers, coding, source code:2, api:2, sdk,
        backend, frontend, javascript:2, typescript:2, python:2, golang:2, rust:2, java, kotlin, c++, react:2,
        node.js, nodejs, vue, angular, django, fastapi, flask, spring boot, kubernetes:2, docker:2, container,
        containers, microservices:2, serverless:2, aws:2, azure, gcp, cloud computing:2, devops:2, ci/cd, terraform,
        linux, git, github, database:2, databases, sql, postgres, postgresql, mysql, mongodb, redis, kafka,
        distributed systems:2, system design:2, scalability, latency, algorithm:2, algorithms, data structures,
        machine learning:2, deep learning:2, neural network, llm:2, llms:2, large language model:2, gpt, claude,
        transformer, artificial intelligence:2, ai, inference, embeddings, vector database:2, open source:2,
        repository, compiler, framework, library, npm, pip, cli, terminal, bash, web development:2, css, html,
        browser, vulnerability, encryption, cybersecurity:2, authentication, oauth, android, ios, iphone, laptop,
        gpu, cpu, chip, semiconductor, hardware, gadget, engineering, debugging, observability, sre, rest api,
        graphql, grpc, tech:1""",
    SCI: """research:2, scientists:2, scientist, researchers:2, experiment:2, experiments, hypothesis, peer-reviewed:2,
        journal, physics:2, chemistry:2, biology:2, genetics:2, genome, dna:2, protein, evolution, neuroscience:2,
        astronomy:2, astrophysics:2, telescope:2, galaxy:2, planet:2, planets, nasa:2, spacecraft:2, quantum:2,
        particle, climate science:2, ecology, species:2, fossil:2, mathematics:2, theorem:2, equation, statistics,
        dataset, preprint:2, arxiv:2, et al:2, findings, laboratory:2, molecule, molecules, science:1""",
    BIZ: """startup:2, startups:2, founder:2, founders:2, entrepreneur:2, entrepreneurship:2, business:2, company,
        strategy, management:2, manager, leadership:2, marketing:2, sales, growth, product management:2,
        product manager:2, customers, revenue, b2b:2, saas:2, venture capital:2, fundraising:2, hiring:2,
        recruiting:2, career:2, careers:2, job:2, jobs:2, interview:2, interviews, resume:2, salary:2, promotion,
        remote work:2, productivity:2, meetings, okrs, kpi, workplace:2, negotiation, branding, seo:2,
        go-to-market:2, pricing, freelance:2, consulting""",
    FIN: """finance:2, financial:2, invest:2, investing:2, investment:2, investments, investor, investors, stock:2,
        stocks:2, shares, equity, mutual fund:2, mutual funds:2, sip:2, etf:2, etfs:2, index fund:2, portfolio:2,
        dividend:2, dividends:2, bond, bonds, interest rate:2, interest rates:2, inflation:2, economy, economic,
        recession:2, gdp:2, central bank:2, rbi:2, federal reserve:2, sensex:2, nifty:2, nasdaq:2, s&p 500:2,
        trading:2, trader, crypto:2, cryptocurrency:2, bitcoin:2, ethereum:2, blockchain, banking, loan:2, loans,
        mortgage:2, credit card:2, credit score:2, tax:2, taxes:2, income tax:2, savings:2, retirement:2, pension:2,
        insurance:2, money, personal finance:3, wealth, net worth:2, fintech:2, upi, ipo:2, earnings, valuation""",
    NEWS: """breaking news:3, election:2, elections:2, government:2, minister:2, prime minister:2, president,
        parliament:2, senate, lok sabha:2, supreme court:2, verdict, politics:2, political:2, war:2, conflict,
        ceasefire:2, protest:2, protests:2, police, killed:2, officials:2, spokesperson:2, said on monday:2,
        said on tuesday:2, said on wednesday:2, said on thursday:2, said on friday:2, live updates:3, sanctions:2,
        refugees, opposition party:2, news:1""",
    HEALTH: """health:2, healthy, medical:2, medicine:2, doctor:2, doctors:2, patients:2, disease:2, diseases:2,
        symptoms:2, treatment:2, diagnosis:2, therapy, mental health:3, anxiety:2, depression:2, stress, sleep:2,
        insomnia:2, nutrition:2, diet:2, calories:2, vitamins:2, supplements:2, weight loss:3, fitness:2,
        workout:3, workouts:3, exercise:2, exercises:2, gym:2, strength training:3, marathon:2, yoga:2,
        meditation:2, cardio:2, muscle:2, muscles, injury, blood pressure:2, diabetes:2, cholesterol:2,
        heart disease:2, cancer:2, vaccine:2, infection, immune system:2, clinical trial, hospital, wellness:2""",
    FOOD: """recipe:3, recipes:3, ingredients:3, cooking:2, cook, bake:2, baking:2, oven:2, tablespoon:3,
        tablespoons:3, teaspoon:3, teaspoons:3, tbsp:3, tsp:3, simmer:3, saute:3, chopped:2, dough:2, flour:2,
        butter:2, garlic:2, onions:2, chicken:2, paneer:2, dal:2, curry:2, masala:2, biryani:3, pasta:2, pizza:2,
        bread:2, cake:2, dessert:2, breakfast:2, dinner:2, vegan:2, vegetarian:2, restaurant:2, restaurants:2,
        cafe:2, chef:2, cuisine:2, kitchen:2, food:2, meal:2, meals:2, snacks, coffee, cocktail:2, wine, grill""",
    TRAVEL: """travel:3, trip:2, trips, itinerary:3, destination:2, destinations:2, tourist:2, tourists, tourism:2,
        vacation:2, holiday, flight:2, flights:2, airport:2, airline:2, airlines, hotel:2, hotels:2, hostel:2,
        resort:2, beach:2, beaches:2, island:2, trek:2, trekking:2, hiking:2, backpacking:3, road trip:3,
        sightseeing:3, things to do:3, places to visit:3, visa:2, passport:2, city guide:2, national park:2,
        heritage, cruise:2""",
    SHOP: """buy:2, price:2, prices:2, deal:2, deals:2, discount:2, sale, coupon:2, add to cart:3, in stock:3,
        out of stock:3, free shipping:3, free delivery:3, shop:2, product, products, best, review, reviews,
        comparison:2, compared, rating, warranty:2, specs:2, specifications:2, brand, wishlist:2, unboxing:2,
        under rs:3, emi:2, refund""",
    LEARN: """tutorial:2, tutorials:2, how to:2, guide, learn:2, learning, course:2, courses:2, lesson:2, lessons:2,
        beginner:2, beginners:2, introduction:2, explained:2, explainer:2, what is:2, definition:2, meaning:2,
        encyclopedia:3, history of:2, overview, cheat sheet:2, examples, step by step:2, exam:2, exams:2,
        students:2, education:2, university, school, language learning:3, vocabulary:2, grammar:2, skills,
        certification:2, mooc:2, lecture:2, lectures:2, textbook:2""",
    ENT: """movie:2, movies:2, film:2, films:2, trailer:2, cinema:2, actor:2, actress:2, box office:2, tv show:2,
        tv series:2, season, episode:2, episodes, netflix:2, streaming, anime:2, music:2, song:2, songs:2,
        album:2, albums, band:2, concert:2, playlist:2, lyrics:2, podcast:2, game:2, games, gaming:2,
        video game:3, video games:3, playstation:2, xbox:2, nintendo:2, esports:2, novel:2, novels, fiction:2,
        poetry:2, painting, comedy:2, meme:2, memes:2, celebrity:2, sports:2, football:2, cricket:3, ipl:3,
        tournament:2, world cup:2, nba:2, nfl:2, olympics:2, tennis:2, books:1, book:1""",
    LIFE: """interior design:3, home decor:3, decor:2, furniture:2, garden:2, gardening:3, houseplants:2, diy:2,
        craft:2, crafts:2, hobby:2, hobbies:2, parenting:3, parents:2, baby:2, babies:2, kids:2, toddler:2,
        pregnancy:2, family:2, relationship:2, relationships:2, dating:2, marriage:2, wedding:2, fashion:2,
        outfit:2, outfits:2, style, skincare:2, makeup:2, beauty, haircut, cleaning:2, organizing:2,
        minimalism:2, apartment, pets:2, dog:2, dogs:2, puppy:2, lifestyle:2, self-care:2, home:1""",
}


def _build_lexicons() -> dict[str, tuple[re.Pattern, dict[str, float]]]:
    out = {}
    for cat, src in _LEX_SRC.items():
        weights: dict[str, float] = {}
        for raw in src.split(","):
            raw = " ".join(raw.split()).lower()
            if not raw:
                continue
            term, _, w = raw.rpartition(":") if re.search(r":\d+(\.\d+)?$", raw) else (raw, "", "")
            weights[term] = float(w) if w else 1.0
        alts = sorted(weights, key=len, reverse=True)
        pat = re.compile(r"(?<![\w])(" + "|".join(re.escape(t) for t in alts) + r")(?![\w])")
        out[cat] = (pat, weights)
    return out


LEXICONS = _build_lexicons()


def lexicon_scores(text: str) -> dict[str, float]:
    """Per category: sum over distinct terms of weight * (1 + ln(count))."""
    text = (text or "").lower()
    out: dict[str, float] = {}
    for cat, (pat, weights) in LEXICONS.items():
        counts = Counter(m.group(1) for m in pat.finditer(text))
        if counts:
            out[cat] = sum(weights[t] * (1 + math.log(n)) for t, n in counts.items())
    return out


# ---------------------------------------------------------------- page types

SCHEMA_TYPES: dict[str, tuple[str | None, str | None, float]] = {
    "recipe": (FOOD, "recipe", 9), "restaurant": (FOOD, None, 6), "foodestablishment": (FOOD, None, 6),
    "menu": (FOOD, None, 4),
    "product": (SHOP, "product_page", 6), "offer": (SHOP, "product_page", 3), "aggregateoffer": (SHOP, "product_page", 3),
    "productgroup": (SHOP, "product_page", 6), "store": (SHOP, None, 3),
    "newsarticle": (NEWS, "article", 3), "reportagenewsarticle": (NEWS, "article", 4), "liveblogposting": (NEWS, "article", 5),
    "scholarlyarticle": (SCI, "research_paper", 6), "medicalscholarlyarticle": (HEALTH, "research_paper", 6),
    "dataset": (SCI, None, 3),
    "softwaresourcecode": (TECH, "code_repository", 6), "softwareapplication": (TECH, "tool_or_app", 3),
    "webapplication": (TECH, "tool_or_app", 2), "mobileapplication": (None, "tool_or_app", 0),
    "techarticle": (TECH, "article", 5), "apireference": (TECH, "documentation", 7),
    "videoobject": (None, "video", 0), "movie": (ENT, None, 7), "tvseries": (ENT, None, 7), "tvepisode": (ENT, None, 7),
    "musicrecording": (ENT, None, 7), "musicalbum": (ENT, None, 7), "musicgroup": (ENT, None, 6),
    "podcastepisode": (ENT, None, 2), "podcastseries": (ENT, None, 2), "book": (ENT, None, 4),
    "videogame": (ENT, None, 7), "sportsevent": (ENT, None, 6), "sportsteam": (ENT, None, 6),
    "course": (LEARN, "homepage", 6), "courseinstance": (LEARN, None, 5), "howto": (LEARN, None, 2),
    "learningresource": (LEARN, None, 4), "definedterm": (LEARN, "reference_entry", 4),
    "medicalwebpage": (HEALTH, None, 6), "medicalcondition": (HEALTH, None, 6), "drug": (HEALTH, None, 5),
    "exerciseplan": (HEALTH, None, 6),
    "hotel": (TRAVEL, None, 7), "lodgingbusiness": (TRAVEL, None, 6), "touristattraction": (TRAVEL, None, 7),
    "touristdestination": (TRAVEL, None, 7), "touristtrip": (TRAVEL, None, 7), "flight": (TRAVEL, None, 6),
    "jobposting": (BIZ, None, 8), "organization": (None, "homepage", 0), "corporation": (BIZ, "homepage", 1),
    "financialproduct": (FIN, None, 6), "bankaccount": (FIN, None, 6), "loanorcredit": (FIN, None, 6),
    "exchangerate": (FIN, None, 6), "investmentfund": (FIN, None, 6),
    "qapage": (None, "discussion_thread", 0), "discussionforumposting": (None, "discussion_thread", 0),
    "socialmediaposting": (None, "discussion_thread", 0),
    "blogposting": (None, "article", 0), "article": (None, "article", 0), "report": (None, "article", 0),
}
OG_TYPES = {
    "video": (None, "video", 0), "video.movie": (ENT, "video", 4), "video.episode": (ENT, "video", 4),
    "video.tv_show": (ENT, "video", 4), "video.other": (None, "video", 0), "music.song": (ENT, None, 5),
    "music.album": (ENT, None, 5), "music.playlist": (ENT, None, 5), "book": (ENT, None, 3),
    "product": (SHOP, "product_page", 5), "og:product": (SHOP, "product_page", 5), "product.item": (SHOP, "product_page", 5),
    "article": (None, "article", 0), "profile": (None, "homepage", 0), "website": (None, None, 0),
}

# URL path words -> (category, content type, points)
PATH_HINTS: list[tuple[re.Pattern, str | None, str | None, float]] = [
    (re.compile(p), c, t, w) for p, c, t, w in [
        (r"/recipes?(/|-|$)", FOOD, "recipe", 5),
        (r"/(food|cooking|dining|restaurants?)(/|$)", FOOD, None, 3),
        (r"/(docs?|documentation|reference|manual|api-reference)(/|$)", TECH, "documentation", 3),
        (r"/(tech|technology|programming|engineering|developers?|ai|software|gadgets)(/|$)", TECH, None, 3),
        (r"/(science|space|research|environment)(/|$)", SCI, None, 3),
        (r"/(abs|pdf)/\d{4}\.\d{4,5}", SCI, "research_paper", 5),
        (r"/(business|companies|startups?|careers?|jobs|work|leadership|marketing)(/|$)", BIZ, None, 3),
        (r"/(markets?|money|finance|investing|economy|personal-finance|mutual-funds|stocks|crypto|tax)(/|$)", FIN, None, 3),
        (r"/(news|world|politics|india|nation|national|elections?|live-updates|breaking)(/|$)", NEWS, None, 2),
        (r"/(health|wellness|fitness|nutrition|diseases?|conditions|medicine|mental-health)(/|$)", HEALTH, None, 3),
        (r"/(travel|destinations?|hotels?|flights?|trip|tourism|places)(/|$)", TRAVEL, None, 3),
        (r"/(dp|gp/product|product|products|item|itm|shop|buy|deals?)(/|$)", SHOP, "product_page", 3),
        (r"/(learn|courses?|tutorials?|lessons?|guide|how-to|wiki)(/|$)", LEARN, None, 2),
        (r"/(entertainment|movies?|film|tv|music|books?|gaming|games|sports?|cricket|football|celebrity)(/|$)",
         ENT, None, 3),
        (r"/(lifestyle|home|garden|parenting|fashion|style|beauty|relationships|pets|diy)(/|$)", LIFE, None, 3),
        (r"/(watch|videos?|shorts|reel)(/|$|\?)", None, "video", 0),
        (r"/(questions|comments|discussion|thread|forum|t)/", None, "discussion_thread", 0),
        (r"/(blog|posts?|articles?|story|stories|\d{4}/\d{2})/", None, "article", 0),
    ]]


# ---------------------------------------------------------------- result

@dataclass
class Verdict:
    category: str
    content_type: str
    confidence: str                     # high | medium | low
    suggestions: list[str]              # top three categories, best first
    scores: dict[str, float]
    reasons: list[str] = field(default_factory=list)   # short, human-readable ("site: allrecipes.com")


DomainPrior = Callable[[str], "dict[str, int] | None"]


def categorize(page, domain_prior: DomainPrior | None = None) -> Verdict:
    """Score every category from the page's signals. `page` is a fetcher.PageContent."""
    url = page.final_url or page.url
    host = host_of(url)
    key = site_key(host)
    scores: Counter[str] = Counter()
    reasons: list[str] = []
    ctype_votes: Counter[str] = Counter()

    def add(cat: str | None, points: float, why: str) -> None:
        if cat and points > 0:
            scores[cat] += points
            reasons.append(f"{why} -> {cat} (+{points:g})")

    # 1. known site
    site = SITES.get(key)
    if site:
        cat, ct, pts = site
        add(cat, pts, f"site {key}")
        if ct:
            ctype_votes[ct] += 3
    elif host.endswith((".edu", ".ac.in", ".ac.uk")):
        add(LEARN, 2, "university site")
    elif host.endswith((".gov", ".gov.in", ".gov.uk", ".nic.in")):
        add(NEWS, 1, "government site")

    # 2. crowd votes for this site
    if domain_prior and not is_generic(host):
        try:
            votes = domain_prior(key) or {}
        except Exception:  # noqa: BLE001 - priors are optional
            votes = {}
        total = sum(votes.values())
        if total >= 3:
            best, n = max(votes.items(), key=lambda kv: kv[1])
            if best in CATEGORIES and n / total >= 0.6:
                add(best, 4 + 4 * n / total, f"{n} of {total} users filed {key} here")

    # 3. page type
    for t in page.schema_types:
        hit = SCHEMA_TYPES.get(t.lower())
        if hit:
            add(hit[0], hit[2], f"page type {t}")
            if hit[1]:
                ctype_votes[hit[1]] += 4
    if page.og_type and page.og_type in OG_TYPES:
        cat, ct, pts = OG_TYPES[page.og_type]
        add(cat, pts, f"og:type {page.og_type}")
        if ct:
            ctype_votes[ct] += 2
    if page.scholarly:
        add(SCI, 4, "scholarly citation tags")
        ctype_votes["research_paper"] += 4

    # 4. URL path
    path = urlsplit(url).path.lower()
    for pat, cat, ct, pts in PATH_HINTS:
        m = pat.search(path)
        if m:
            add(cat, pts, f"URL {m.group(0).rstrip('/')}")
            if ct:
                ctype_votes[ct] += 2

    # 5. words, weighted by where they appear
    fields = [
        (page.title or "", 3.0, "title"),
        (page.description or "", 2.0, "description"),
        (" , ".join(page.keywords), 2.5, "page keywords"),
        (" , ".join(page.sections), 3.0, "page section"),
        (" , ".join(page.headings), 1.5, "headings"),
        (re.sub(r"[-_/]+", " ", path), 1.5, "URL words"),
    ]
    for text, weight, name in fields:
        for cat, s in lexicon_scores(text).items():
            scores[cat] += s * weight
        if text:
            top = max(lexicon_scores(text).items(), key=lambda kv: kv[1], default=None)
            if top and top[1] * weight >= 4:
                reasons.append(f"{name} words -> {top[0]}")
    body = page.text[:8000]
    if body:
        words = max(1, len(body.split()))
        damp = 1 / math.sqrt(max(1.0, words / 400))   # long pages shouldn't drown the title
        for cat, s in lexicon_scores(body).items():
            scores[cat] += s * damp

    ranked = sorted(((c, round(v, 2)) for c, v in scores.items() if v > 0), key=lambda kv: -kv[1])
    if not ranked:
        category, confidence = LEARN, "low"
        reasons.append("no clear signals")
    else:
        category, top = ranked[0]
        second = ranked[1][1] if len(ranked) > 1 else 0.0
        if top >= 12 and top >= 1.8 * second:
            confidence = "high"
        elif top >= 6 and top >= 1.3 * second:
            confidence = "medium"
        else:
            confidence = "low"
    suggestions = [c for c, _ in ranked[:3]] or [LEARN]
    return Verdict(category=category, content_type=_content_type(page, path, ctype_votes),
                   confidence=confidence, suggestions=suggestions, scores=dict(ranked), reasons=reasons[:8])


def _content_type(page, path: str, votes: Counter) -> str:
    if page.extraction == "pdf":
        votes["research_paper" if page.scholarly or re.search(r"\babstract\b", page.text[:3000], re.I)
              else "article"] += 3
    if path in ("", "/") and not votes:
        return "homepage"
    if votes:
        return votes.most_common(1)[0][0]
    slug = path.rstrip("/").rsplit("/", 1)[-1]
    if page.word_count >= 300 or slug.count("-") >= 2:
        return "article"
    return "other"


# ---------------------------------------------------------------- tags

STOPWORDS = set("""a about above after again against all am an and any are as at be because been before being below
between both but by can could did do does doing down during each few for from further had has have having he her here
hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on
once only or other our ours ourselves out over own same she should so some such than that the their theirs them
themselves then there these they this those through to too under until up very was we were what when where which
while who whom why will with you your yours yourself yourselves also get got one two new like make made use used using
way ways may might must much many every per via vs etc i'm it's don't can't you're we're let's lets here's
best top guide complete ultimate review reviews official home page site website online free today latest update
news blog post read article video watch learn more click sign login subscribe""".split())
_WORD = re.compile(r"[a-z][a-z0-9+#.-]*[a-z0-9+#]|[a-z]")


def _phrases(text: str) -> list[str]:
    toks = [t for t in _WORD.findall(text.lower())]
    out = []
    run: list[str] = []
    for t in toks + ["."]:
        if t in STOPWORDS or len(t) < 3 or t.isdigit():
            if run:
                out.append(run)
            run = []
        else:
            run.append(t)
    grams = []
    for r in out:
        grams += r
        grams += [" ".join(r[i:i + 2]) for i in range(len(r) - 1)]
    return grams


GENERIC_TERMS = {"news", "tech", "science", "book", "books", "best", "review", "reviews", "guide", "learn", "how to",
                 "what is", "home", "health", "food", "travel", "money", "business", "music", "game", "games",
                 "tbsp", "tsp", "tablespoon", "tablespoons", "teaspoon", "teaspoons", "oven", "minutes"}


def extract_tags(page, category: str | None = None, limit: int = 6) -> list[str]:
    """Page-provided tags first (meta keywords, topics), then the most prominent phrases."""
    tags: list[str] = []
    cat = (category or "").lower()

    def push(t: str) -> None:
        t = re.sub(r"\s+", " ", t.strip().lower().lstrip("#"))[:30].strip()
        if (t and t != cat and t not in tags and t not in STOPWORDS and not t.isdigit()
                and len(t.split()) <= 3 and len(t) >= 2):
            tags.append(t)

    for k in page.keywords[:8]:
        push(k)
    if len(tags) >= limit:
        return tags[:limit]
    # Specific terms of the chosen category that the page uses (kubernetes, sourdough, sip...).
    if category in LEXICONS:
        pat, weights = LEXICONS[category]
        blob = " ".join([page.title or "", page.description or "", " ".join(page.headings), page.text[:6000]]).lower()
        found = Counter(m.group(1) for m in pat.finditer(blob))
        for term, _ in sorted(found.items(), key=lambda kv: (-kv[1] * weights[kv[0]], kv[0]))[:3]:
            if weights[term] >= 2 and term not in GENERIC_TERMS:
                push(term)
    score: Counter[str] = Counter()
    for text, w in ((page.title or "", 4), (page.description or "", 2), (" ".join(page.headings), 2),
                    (page.text[:6000], 1)):
        for g in _phrases(text):
            score[g] += w * (1.5 if " " in g else 1)
    for g, s in score.most_common(40):
        if s < 5:
            break
        # skip words already covered by a chosen tag (and phrases made of them)
        chosen = {w for t in tags for w in t.split()}
        if any(w in chosen for w in g.split()):
            continue
        push(g)
        if len(tags) >= limit:
            break
    return tags[:limit]


# ---------------------------------------------------------------- summary

_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(])")
_BOILER = re.compile(r"cookie|subscribe|sign up|sign in|log in|newsletter|all rights reserved|javascript|"
                     r"advertisement|click here|privacy policy|terms of (use|service)|accept|skip to", re.I)


def _sentences(text: str) -> list[str]:
    out = []
    for para in re.split(r"\n+", text):
        para = para.strip()
        if len(para) < 25:
            continue
        out += [s.strip() for s in _SENT.split(para) if 25 <= len(s.strip()) <= 320]
    return out


def extract_summary(page, content_type: str | None = None, max_chars: int = 400) -> str:
    """Up to two sentences taken from the page: its own description first, then the sentences of the
    opening that best match the title. Falls back to describing what the link is."""
    title = (page.title or "").strip()
    picked: list[str] = []
    desc = re.sub(r"\s+", " ", (page.description or "")).strip()
    if len(desc) >= 50 and not _BOILER.search(desc):
        picked = _sentences(desc)[:2] or [desc[:300]]
    if len(picked) < 2 and page.text:
        title_words = set(_phrases(title))
        sents = _sentences(page.text[:6000])[:40]
        usable = [(i, s) for i, s in enumerate(sents)
                  if not _BOILER.search(s) and s not in picked and not (desc and s[:60] in desc)]
        if usable and not picked:
            picked.append(usable.pop(0)[1])      # the opening sentence usually says what the page is
        if usable and len(picked) < 2:
            # then the sentence that best matches the title, preferring earlier ones
            best = max(usable, key=lambda it: len(title_words & set(_phrases(it[1]))) * 2 + max(0.0, 2 - it[0] * 0.2))
            picked.append(best[1])
    text = " ".join(p if p.endswith((".", "!", "?")) else p + "." for p in picked)
    if len(text) > max_chars:
        text = text[:max_chars].rsplit(" ", 1)[0].rstrip(",;:") + "..."
    if text:
        return text
    what = "link" if content_type in (None, "other") else content_type.replace("_", " ")
    site = page.site_name or host_of(page.final_url or page.url)
    if title:
        art = "An" if what[0] in "aeiou" else "A"
        return f"{title}. {art} {what} from {site}; no readable text was available, so open it for the details."
    art = "An" if what[0] in "aeiou" else "A"
    return f"{art} {what} from {site}. No readable text was available, so open it for the details."
