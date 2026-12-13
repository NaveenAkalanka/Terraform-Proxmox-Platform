# tflint settings for pve-01. Docs: task-22 (CI quality gates)
plugin "terraform" {
  enabled = true
  preset  = "recommended" # the rules HashiCorp considers essential; "all" adds style rules
}