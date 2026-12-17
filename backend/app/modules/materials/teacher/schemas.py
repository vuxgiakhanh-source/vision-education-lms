from pydantic import BaseModel, ConfigDict, Field

class UpdateMaterial(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    description: str = Field(max_length=250)
    # Mô tả cô thấy lúc mở hộp sửa; khác DB nghĩa là tab khác vừa sửa.
    previous_description: str = Field(max_length=250)
