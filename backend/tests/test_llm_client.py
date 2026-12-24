import unittest
from unittest.mock import MagicMock, patch

from openai import APIError

from app.llm import create_json_chat_completion


class JSONCompletionCompatibilityTest(unittest.TestCase):
    def test_retries_without_response_format_when_provider_rejects_it(self):
        completion = MagicMock()
        completion.choices[0].message.content = "{}"

        error = APIError(
            "response_format json_object is not supported",
            request=MagicMock(),
            body=None,
        )
        error.status_code = 400

        client = MagicMock()
        client.chat.completions.create.side_effect = [error, completion]

        with (
            patch("app.llm.create_llm_client", return_value=client),
            patch("app.llm.resolve_llm_model", return_value="test-model"),
        ):
            result = create_json_chat_completion([], temperature=0.1)

        self.assertIs(result, completion)
        self.assertEqual(client.chat.completions.create.call_count, 2)

        first_kwargs = client.chat.completions.create.call_args_list[0].kwargs
        second_kwargs = client.chat.completions.create.call_args_list[1].kwargs
        self.assertEqual(first_kwargs["response_format"], {"type": "json_object"})
        self.assertNotIn("response_format", second_kwargs)


if __name__ == "__main__":
    unittest.main()
