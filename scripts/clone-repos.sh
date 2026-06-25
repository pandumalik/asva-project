#!/bin/bash

# Exit on error
set -e

# Get the directory of the script and workspace root
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Define paths
INPUT_FILE="$SCRIPT_DIR/repo-list.txt"
TARGET_DIR="$WORKSPACE_DIR/data/apps-repo"

# Ensure the input file exists
if [ ! -f "$INPUT_FILE" ]; then
    echo "Error: Input file '$INPUT_FILE' not found!" >&2
    exit 1
fi

# Create target directory if it doesn't exist
mkdir -p "$TARGET_DIR"

# Decide on the clone method (https or ssh, default to https)
# Usage: ./scripts/clone-repos.sh [https|ssh]
CLONE_METHOD="https"
if [ "$1" == "ssh" ]; then
    CLONE_METHOD="ssh"
fi

echo "========================================"
echo "Starting clone process..."
echo "Input file   : $INPUT_FILE"
echo "Target dir   : $TARGET_DIR"
echo "Clone method : $CLONE_METHOD"
echo "========================================"

CURRENT_LANG=""

# Read the file line by line
while IFS= read -r raw_line || [ -n "$raw_line" ]; do
    # Trim leading/trailing whitespace and carriage returns
    line=$(echo "$raw_line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/\r//g')

    # Skip if line is empty
    if [ -z "$line" ]; then
        continue
    fi

    # Check if this line is a language header (starts with #)
    if [[ "$line" =~ ^# ]]; then
        # Extract language name, remove '#' and convert to lowercase (e.g., "#Java" -> "java")
        CURRENT_LANG=$(echo "$line" | sed 's/^#//' | tr '[:upper:]' '[:lower:]')
        continue
    fi

    # Verify that we have a current language set
    if [ -z "$CURRENT_LANG" ]; then
        echo "Warning: Repository '$line' listed before any language header. Skipping." >&2
        continue
    fi

    # Determine remote repo URL
    if [ "$CLONE_METHOD" == "https" ]; then
        REPO_URL="https://github.com/bfi-finance/${line}.git"
    else
        REPO_URL="git@github.com:bfi-finance/${line}.git"
    fi

    # Define target path for this repository (e.g. sample-repo/java/bfi-incentive-api)
    REPO_TARGET_DIR="$TARGET_DIR/$CURRENT_LANG/$line"

    echo "Repository: $line (Language: $CURRENT_LANG)"

    # Check if target repository directory already exists
    if [ -d "$REPO_TARGET_DIR" ]; then
        echo "  -> Already cloned at $REPO_TARGET_DIR. Skipping."
    else
        echo "  -> Cloning from $REPO_URL into $REPO_TARGET_DIR..."
        # Ensure the language subdirectory exists
        mkdir -p "$TARGET_DIR/$CURRENT_LANG"
        if git clone "$REPO_URL" "$REPO_TARGET_DIR"; then
            echo "  -> Successfully cloned $line."
        else
            echo "  -> Error: Failed to clone $line." >&2
        fi
    fi
    echo "----------------------------------------"
done < "$INPUT_FILE"

echo "All clone operations completed!"
