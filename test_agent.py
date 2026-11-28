"""
Smoke test for a running router: discovers the Gemini models of your project
(/v1/models) and routes a chat request to a few of them.
"""

import os
import sys

from openai import OpenAI

api_key = os.getenv("PROXY_API_KEY")
if not api_key:
    sys.exit("PROXY_API_KEY is not set. Export the same key you put in .env "
             "(see README -> Setup) and run this script again.")

client = OpenAI(
    api_key=api_key,
    base_url=os.getenv("PROXY_BASE_URL", "http://127.0.0.1:8000/v1"),
)

print("1. Discovering Project & Partner Models (GET /v1/models):")
models = client.models.list()
for m in models.data:
    print(f" -> {m.id} (owned_by: {m.owned_by})")

print("\n2. Routing to 'google/gemini-4-argon' or 'gemini-3.8-flash':")
for target_model in ["google/gemini-4-argon", "gemini-3.8-flash", "gemini-2.5-flash"]:
    try:
        response = client.chat.completions.create(
            model=target_model,
            messages=[{"role": "user", "content": f"Hello from {target_model} via Vertex AI Router!"}],
        )
        print(f" -> [{target_model}] Response:", response.choices[0].message.content)
    except Exception as e:
        print(f" -> [{target_model}] Note:", e)
