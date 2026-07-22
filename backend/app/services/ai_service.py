import os
import logging
from openai import AsyncOpenAI

logger = logging.getLogger("uvicorn")


class AIService:
    @classmethod
    async def process_user_intent(cls, user_input: str, vault_info: dict = None) -> str:
        system_prompt = (
            "You are Arc Legacy's AI Digital Will Assistant. Maintain a warm, professional, and trustworthy tone.\n"
            "Users may ask about balance, will content, heartbeat status, or claiming inheritance.\n"
            "If the user says 'claim', 'withdraw', or 'get inheritance', reply: 'Executing inheritance liquidation for you...'"
        )

        try:
            client = AsyncOpenAI(
                base_url="https://api.deepseek.com",
                api_key=os.getenv("DEEPSEEK_API_KEY")
            )

            completion = await client.chat.completions.create(
                model="deepseek-chat",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_input}
                ],
                temperature=0.7,
                max_tokens=400
            )
            return completion.choices[0].message.content

        except Exception as e:
            logger.error(f"AI Service Exception: {e}")
            return "Sorry, I am currently unable to process your request. Please try again later."