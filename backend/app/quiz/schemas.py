"""自测题相关数据模型。"""

from pydantic import BaseModel, ConfigDict, Field

from app.evidence import EvidenceRef


class LLMQuizOption(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str | None = None
    text: str


class LLMQuizQuestion(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question: str
    options: list[LLMQuizOption] = Field(default_factory=list)
    answer_key: str
    explanation: str = ""
    cue_ids: list[str] = Field(default_factory=list)


class LLMQuiz(BaseModel):
    model_config = ConfigDict(extra="ignore")

    questions: list[LLMQuizQuestion] = Field(default_factory=list)


class QuizOptionOut(BaseModel):
    key: str
    text: str


class QuizQuestionOut(BaseModel):
    id: str
    question: str
    options: list[QuizOptionOut]
    answer_key: str
    explanation: str
    start: float
    timestamp: str
    evidence: list[EvidenceRef]


class QuizResult(BaseModel):
    questions: list[QuizQuestionOut]
