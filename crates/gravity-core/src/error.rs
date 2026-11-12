use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ErrorKind {
    /// A field is missing or outside its allowed range.
    Invalid,
    /// The request asks for a regime the model does not cover (inside a horizon, v ≥ c, …).
    Domain,
    /// The computation hit its step or sample budget.
    Budget,
    /// The operation does not exist.
    Unsupported,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Error {
    pub kind: ErrorKind,
    pub message: String,
}

impl Error {
    pub fn invalid(m: impl Into<String>) -> Error {
        Error {
            kind: ErrorKind::Invalid,
            message: m.into(),
        }
    }
    pub fn domain(m: impl Into<String>) -> Error {
        Error {
            kind: ErrorKind::Domain,
            message: m.into(),
        }
    }
    pub fn budget(m: impl Into<String>) -> Error {
        Error {
            kind: ErrorKind::Budget,
            message: m.into(),
        }
    }
    pub fn unsupported(m: impl Into<String>) -> Error {
        Error {
            kind: ErrorKind::Unsupported,
            message: m.into(),
        }
    }
    pub fn kind_str(&self) -> &'static str {
        match self.kind {
            ErrorKind::Invalid => "invalid",
            ErrorKind::Domain => "domain",
            ErrorKind::Budget => "budget",
            ErrorKind::Unsupported => "unsupported",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.kind_str(), self.message)
    }
}

pub type Res<T> = Result<T, Error>;
