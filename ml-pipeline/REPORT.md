# SignSync: ASL Sign Recognition with a Conformer (Progress Report)

## 1. Goal
Recognise 20 American Sign Language (ASL) signs from a webcam. MediaPipe Holistic extracts hand, face and body
landmarks from each frame, and a small Conformer network classifies the sign.

The 20 signs: bye, callonphone, drink, fine, happy, hello, home, hungry, no, please, sad, see, sick, sleep,
thankyou, time, wait, water, where, yes.

## 2. Dataset
- **Source:** Kaggle "Google - Isolated Sign Language Recognition" (asl-signs). It provides MediaPipe landmarks, not raw video.
- **Used:** all 7,597 recordings of the 20 chosen signs. After cleaning, **6,679** remain. A recording is dropped if hands are visible in under 30% of its frames, or if it has fewer than 5 frames.
- **Signers:** 21 different people.
- **Split by signer, so the test measures accuracy on people the model has never seen:**

| Split | Signers | Recordings |
|---|---|---|
| Train | 15 | 4,734 |
| Validation | 2 | 679 |
| Test | 4 | 1,266 |

- **Pre-processing:** each sign is trimmed to the frames where hands are visible, then resampled to 60 frames.

## 3. Model
- **Input per frame (172 features):**
  - both hands, 21 points each, with hand shape normalised;
  - wrist and fingertip positions relative to the nose;
  - 13 face/body points: nose, eyes, ears, mouth corners, shoulders, elbows, forehead, chin.
  - Positions are divided by the signer's shoulder width and nose-to-shoulder height, so camera distance does not matter and the model knows where on the face or body the hand is.
- **Network:** 3 Conformer blocks (feed-forward, 4-head self-attention, depthwise convolution with kernel 15), width 128, **1,182,996 parameters**.
- **Training:** AdamW (lr 5e-4, weight decay 0.01), 5 warm-up epochs then cosine schedule, dropout 0.2, label smoothing 0.1. CPU only, about 66 minutes.
- **Augmentation:** zoom, shift, jitter, speed change, cut ends, dropped hand frames, random left/right mirror.
- Early stopping ended training at epoch 49. The saved model is from epoch 29, which had the best validation accuracy.

## 4. Results

| Train | Validation | **Test (4 unseen signers)** | Stress test (augmented) |
|---|---|---|---|
| 97.5% | 96.8% | **85.3%** (1,080 / 1,266) | 84.0% |

### Accuracy for each sign (test set)

| Sign | Acc. | Sign | Acc. |
|---|---|---|---|
| hello | 97% | callonphone | 89% |
| bye | 96% | thankyou | 88% |
| home | 95% | sleep | 87% |
| time | 95% | drink | 86% |
| sick | 92% | hungry | 85% |
| no | 91% | yes | 84% |
| water | 91% | see | 80% |
| where | 91% | happy | 77% |
| wait | 74% | please | 72% |
| fine | 69% | sad | 68% |

- **Strongest:** hello, bye, home, time. These have distinctive hand positions.
- **Weakest:** sad, fine, please, wait, happy.
- **Most common mistakes (number of test recordings):** sad→wait (9), yes→time (8), sad→sleep (8), please→hungry (8), fine→time (7), happy→thankyou (7).

### Accuracy for each test signer

| Signer | 62590 | 32319 | 49445 | 4718 |
|---|---|---|---|---|
| Accuracy | 98% | 86% | 86% | 63% |

Signer 4718 is the hardest: this person's hand shape lies outside the range of the training signers. Without 4718 the test accuracy is 90.1%.

### Live webcam test
The model was also tested live on a webcam with `live_predict.py`. The test was repeated several times and by
several different people, and the model recognised the signs correctly. No signs of overfitting were seen in
practice. The number of trials and correct answers was not counted, so this supports the test result above but is
not a measured accuracy. The measured accuracy on unseen signers remains 85.3%.

### Precision, recall and F1 per sign (test set, 1,266 recordings)

| Sign | Precision | Recall | F1 | Recordings |
|---|---|---|---|---|
| bye | 81.7% | 95.7% | 88.2% | 70 |
| callonphone | 88.9% | 88.9% | 88.9% | 54 |
| drink | 94.2% | 85.5% | 89.7% | 76 |
| fine | 79.2% | 69.1% | 73.8% | 55 |
| happy | 75.0% | 77.3% | 76.1% | 66 |
| hello | 98.2% | 96.6% | 97.4% | 58 |
| home | 95.5% | 95.5% | 95.5% | 66 |
| hungry | 73.5% | 84.7% | 78.7% | 59 |
| no | 98.0% | 90.6% | 94.1% | 53 |
| please | 87.3% | 71.6% | 78.7% | 67 |
| sad | 93.6% | 67.7% | 78.6% | 65 |
| see | 100.0% | 80.0% | 88.9% | 65 |
| sick | 98.2% | 91.8% | 94.9% | 61 |
| sleep | 84.1% | 86.6% | 85.3% | 67 |
| thankyou | 67.2% | 88.2% | 76.3% | 51 |
| time | 60.0% | 95.5% | 73.7% | 66 |
| wait | 84.5% | 74.2% | 79.0% | 66 |
| water | 100.0% | 91.0% | 95.3% | 67 |
| where | 87.7% | 91.4% | 89.5% | 70 |
| yes | 88.5% | 84.4% | 86.4% | 64 |
| **Macro average** | 86.8% | 85.3% | 85.4% | 1266 |
| **Weighted average** | 86.9% | 85.3% | 85.5% | 1266 |

Precision and recall are balanced (macro F1 85.4%). Time (precision 60.0%, recall 95.5%) and thankyou (67.2% / 88.2%) are over-predicted: yes, fine and hungry are often called time, happy and wait are often called thankyou. Sad (93.6% / 67.7%) and see (100% / 80.0%) are precise but miss many real recordings.

### Confusion matrix

![Confusion matrix, counts](confusion_matrix_counts.png)

![Confusion matrix, row-normalised](confusion_matrix_normalised.png)

## 5. Comparison with the literature
The numbers below are **not directly comparable**. The tasks, vocabulary sizes and metrics differ. The table gives context only.

| Work | Task | Result |
|---|---|---|
| **This work** | 20 ASL signs, MediaPipe landmarks, Conformer, signer-independent | **85.3%** accuracy |
| Kaggle GISLR 1st place (Hoyso48; 1D-conv + transformer, 118 landmarks) | 250 ASL signs, same landmark data | about 89.3% accuracy (as reported in the literature) |
| Siformer (pose-based transformer, arXiv 2503.20436) | 100 ASL words (WLASL100), standard split | 86.50% top-1 accuracy |
| Pose-based transformer with MediaPipe keypoint normalisation (KAIST) | 100 ASL words (WLASL-100) | 83.26% accuracy |
| Pose-based transformer on hand and face keypoints (arXiv 2511.13126) | 64 Argentine signs (LSA64), signer-independent | 91.09% accuracy |
| Haque et al., ICCV 2025 Workshop (arXiv 2508.09372) | Continuous sentence recognition, Isharah-1000 dataset | Signer-Invariant Conformer: 13.07% WER on the signer-independent task |

- The Kaggle winners solve a much harder problem (250 classes) and reach about 89%. Our model reaches 85.3% on 20 classes with a small 1.2M-parameter network.
- On 100 ASL words (WLASL100), pose-based transformers reach about 83-87%. Our 85.3% on 20 words is in the same range; with fewer classes our task is easier, so we describe the result as comparable, not better.
- Haque et al. is the source of our Conformer idea. They do continuous sentence recognition, measured by word error rate, so their number cannot be set against our accuracy. We use a small Conformer as an isolated-sign classifier. It is **inspired by** their paper, not a reproduction.
- Our result is signer-independent, which is the stricter and more realistic setting. Accuracy on seen signers (train 97.5%, val 96.8%) is much higher than on new signers.

## 6. Notes on the evaluation
- The gap between train (97.5%) and test (85.3%) comes mostly from new-signer variation, not only from memorisation: validation (96.8%) is close to train, signer 62590 reaches 98%, and without signer 4718 the test accuracy is 90.1%.
- Results are from one training run (seed 0); in earlier runs, changing the seed moved test accuracy by about 1 point.
- The test signers were also used to compare earlier models during development.

## 7. Future work
- More signers or more data for the weak signs (sad, fine, please, wait, happy).
- Several seeds, to report mean and standard deviation.
- Repeat the live test with counts (signs tried, signers, correct answers) to report a live accuracy.

## Sources
- Haque et al., [A Signer-Invariant Conformer and Multi-Scale Fusion Transformer for Continuous Sign Language Recognition](https://arxiv.org/abs/2508.09372)
- Siformer: [arXiv 2503.20436](https://arxiv.org/abs/2503.20436); pose-based transformer on LSA64: [arXiv 2511.13126](https://arxiv.org/pdf/2511.13126v1)
- [Isolated Sign Language Recognition with Segmentation and Pose Estimation](https://arxiv.org/html/2512.14876v1) (source of the 89.3% figure for the Kaggle top method)
- Kaggle competition: Google - Isolated Sign Language Recognition
