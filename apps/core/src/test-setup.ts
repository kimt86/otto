// core 시험 공통 준비: 모듈 목록(MODULES)은 process.env 를 읽으므로 실제 홈 폴더로 새는 기본값을 시험 폴더로 가둔다.
// 영상 글 폴더 기본값은 ~/video-blog — 그대로 두면 사용자의 실제 글이 계획 셈(영상 글 편수)·돌아보기 기록 수에 섞인다
// (W9 합침 때 reviews.test 「안 닿았으면 짚기 줄」이 records 2 ≠ 1 로 깨졌던 원인).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

if (!process.env.OTTO_VIDEO_BLOG_DIR) process.env.OTTO_VIDEO_BLOG_DIR = mkdtempSync(path.join(tmpdir(), "otto-test-video-blog-"));
// 계정 목록도 저장소 자리표시자(config/accounts.json)로 가둔다 — 이 맥에 실제 계정 파일(config/accounts.local.json, C3-1)이 있어도 시험에 섞이지 않게
if (!process.env.OTTO_ACCOUNTS_FILE) process.env.OTTO_ACCOUNTS_FILE = path.resolve(import.meta.dirname, "../../../config/accounts.json");
