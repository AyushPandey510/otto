"""Starter category taxonomy for LinkVault (v0).

Design rules:
- One primary category per link (flat, 12 buckets). Fine-grained meaning goes in
  free-form tags, so the category list can stay small and stable.
- Categories describe the *topic* of the link. The *format* (article, video, repo,
  product page...) is a separate field, so "a YouTube video about Kubernetes" is
  Technology + video, not "Videos".
- Users can later add their own categories; the model then picks from the user's
  list plus these defaults.
"""

CATEGORIES: dict[str, str] = {
    "Technology & Engineering": "Software, programming, cloud, AI/ML, dev tools, architecture, hardware.",
    "Science & Research": "Academic papers, scientific findings, math, space, nature.",
    "Business & Career": "Startups, management, marketing, productivity, jobs, careers.",
    "Finance & Money": "Personal finance, investing, banking, economics, crypto.",
    "News & Current Affairs": "Time-sensitive news, politics, world events.",
    "Health & Fitness": "Medicine, wellness, nutrition, mental health, exercise, sleep.",
    "Food & Cooking": "Recipes, restaurants, cooking techniques, drinks.",
    "Travel & Places": "Destinations, guides, itineraries, maps, local tips.",
    "Shopping & Products": "Product pages, reviews, deals, wishlists, comparisons.",
    "Learning & Reference": "Tutorials, courses, encyclopedia entries, how-tos outside tech.",
    "Entertainment & Culture": "Music, movies, TV, games, books, art, sports, humor.",
    "Lifestyle & Home": "Home, family, parenting, fashion, hobbies, DIY, relationships.",
}

CONTENT_TYPES = [
    "article", "video", "code_repository", "documentation", "research_paper",
    "product_page", "recipe", "discussion_thread", "reference_entry",
    "homepage", "tool_or_app", "other",
]
