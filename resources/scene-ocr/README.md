# 场景文字复核模型

本目录提供 PaddleOCR 的 PP-OCRv5_server_rec ONNX 模型，用于路牌、收费站名称和低置信水印时间的本机复核。

- 模型来自 https://huggingface.co/PaddlePaddle/PP-OCRv5_server_rec_onnx
- 上游项目为 https://github.com/PaddlePaddle/PaddleOCR
- 许可证为 Apache License 2.0，全文见本目录 `LICENSE`
- `inference.onnx` 与 `inference.yml` 来自上述模型仓库

识别照片在本机处理，运行时无需上传图片或连接模型下载服务。
